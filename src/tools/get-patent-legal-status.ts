import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { EpoClient, OpsApiError, isOpsInterruption } from "../epo-client.js";
import { parseLegalEvents, parseRegister, type LegalEvent, type RegisterData } from "../parsers.js";
import { createHelpers } from "../helpers.js";
import { normaliseDocNumber } from "../fallback.js";
import { isGrantEvent, isRefusalEvent, isSpcEvent, summarizeLegalStatus } from "../legal.js";
import { documentNumberParam, inputFormatParam } from "./params.js";

const DOCUMENTS_NOTE =
  "Examination correspondence (examiner's objections, applicant's replies, amended claims) is not available via OPS. " +
  "Its documents are listed at documentsUrl in the European Patent Register; reading them requires a browser or web access.";

/** EP publication number in epodoc form (EP2170959) from epodoc or docdb input; null for other countries. */
export function registerNumber(documentNumber: string): string | null {
  const m = documentNumber.trim().toUpperCase().match(/^EP[.\s]?(\d{5,})/);
  return m ? `EP${m[1]}` : null;
}

/** Once legal events are ready, wait at most this long for the Register so it never slows the tool much. */
const REGISTER_EXTRA_WAIT_MS = 10_000;

function withRegisterDeadline(p: Promise<RegisterResult>, epNumber: string): Promise<RegisterResult> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<RegisterResult>((resolve) => {
    timer = setTimeout(() => resolve({ lookedUp: epNumber, documentsNote: DOCUMENTS_NOTE,
      unavailable: "EP Register lookup timed out; retry for prosecution data." }), REGISTER_EXTRA_WAIT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

type RegisterResult =
  | (RegisterData & { lookedUp: string; documentsNote: string })
  | { lookedUp: string; unavailable: string; documentsNote: string };

export function registerGetPatentLegalStatus(server: McpServer, client: EpoClient) {
  const { errorResult, jsonResult } = createHelpers(client);

  async function fetchRegister(epNumber: string): Promise<RegisterResult> {
    const base = { lookedUp: epNumber, documentsNote: DOCUMENTS_NOTE };
    try {
      const parsed = parseRegister(await client.getRegister(epNumber));
      return parsed ? { ...base, ...parsed } : { ...base, unavailable: "The EP Register returned no record for this number." };
    } catch (e) {
      const reason =
        e instanceof OpsApiError && e.status === 404 ? "No EP Register record found for this number."
        : isOpsInterruption(e) ? "EP Register lookup was rate-limited or deferred by OPS; retry later for prosecution data."
        : `EP Register lookup failed: ${e instanceof Error ? e.message : String(e)}`;
      return { ...base, unavailable: reason };
    }
  }

server.registerTool(
  "get_patent_legal_status",
  {
    description: `Get the legal status history for a patent: grant events, oppositions, lapsing, withdrawals, etc.

IMPORTANT — LEGAL: Only report legal status based on events returned by this tool. Never guess whether a patent is in force, expired, or withdrawn.

Use the returned history to assess grant, refusal, lapse and other events. Summary flags indicate recorded events, not a definitive current legal status. All-false flags do not establish that an application is pending. A refusal may be appealed or superseded; check later events and the relevant register before concluding its present status.

Returns a statusSummary object with:
- Flags: granted, refused, lapsed, oppositionFiled, spcOrPte
- refusalEvents: explicit refusal records with their original code, country, dates and text, regardless of event_types filtering
- spcStates: EP contracting states with an SPC registration
- SPC certificate numbers themselves (kind I1/I2/C1, e.g. LU92936I) have no legal-status record: OPS files SPC events under the basic patent (EP2170959), so query that number
- SPC expiry is not provided by OPS; spcOrPteDetails carries the marketing-authorisation number and date from the national register entry, from which the term can be estimated
- statusSummary is always computed from the full event list; event_types only filters the legalEvents echoed back
- keyEvents: human-readable summary of important events
- lapsedStates: EP contracting state codes where patent has lapsed (from PG25 events, e.g. ["AT","CH","CY","DE"])
- activeStates: EP contracting state codes where annual fees are paid (from PGFP events, e.g. ["FR","GB","NL"])
- spcOrPteDetails: free text with SPC/PTE duration or details when available

Plus the full list of raw legal events. Each event now includes refCountryCode (contracting state), effectiveDate, freeText, and yearOfFeePayment when available from the OPS data.

For EP numbers, a register object adds EP Register data (OPS register service):
- currentStatus: the EPO Register's procedural status of the EP application/patent, e.g. "No opposition filed within time limit", "Patent revoked", "The application is deemed to be withdrawn". It describes the stage of the EPO procedure, not whether the patent is in force in a given country: after grant, rights are national — use lapsedStates/activeStates and the legal events for that.
- prosecution: examination, opposition and appeal steps in date order, with dates such as dispatch and reply, e.g. each communication from the examining division (EXRE), oral proceedings (ORAL), intention to grant (IGRA), its disapproval (IGRE), opposition observations (OBSO), rejection of opposition (REJO)
- examinationCommunications: number of examining-division communications before grant or withdrawal
The legal events record only the first examination report; the register lists every round and the applicant's reply dates.

NOT AVAILABLE through OPS: the content of examination correspondence — the examiner's objections, the applicant's replies and amended claims. These are documents in the "All documents" tab of the European Patent Register; register.documentsUrl links to that page for the application (reading it requires a browser or web access). Do not infer the substance of objections from the step list.

For non-EP numbers no register lookup is made; pass the EP family member (see get_patent_family) for EP prosecution data.`,
    inputSchema: {
      document_number: documentNumberParam.describe('Patent publication number, e.g. "EP1000000" or "US10000000"'),
      input_format: inputFormatParam,
      event_types: z
        .array(z.enum(["grant", "refusal", "lapse", "opposition", "spc_pte", "withdrawal", "abandonment", "fee_payment"]))
        .optional()
        .describe('Filter to specific event categories. Omit to return all events. Use ["grant", "lapse", "spc_pte"] for a concise view.'),
      condensed: z
        .boolean()
        .default(false)
        .describe("When true, collapse repetitive events (e.g. annual PGFP fee payments per state) into summaries. Useful for patents with 100+ events."),
      include_register: z
        .boolean()
        .default(true)
        .describe("For EP numbers, add EP Register status and prosecution steps (one extra OPS request). Ignored for other countries."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ document_number, input_format, event_types, condensed, include_register }) => {
    client.startToolCall();
    try {
      // The Register request runs alongside the legal-events request and never
      // fails the tool: legal events are returned even when the Register is unavailable.
      const epNumber = include_register === false ? null : registerNumber(document_number);
      const registerPromise = epNumber ? fetchRegister(epNumber) : null;

      // Same epodoc gap as the family endpoint: some US publications resolve
      // only in docdb format with a kind code.
      let raw: string;
      let resolvedAs = document_number;
      const norm = normaliseDocNumber(document_number, input_format);
      try {
        raw = await client.getLegalStatus(norm.number, norm.format);
        resolvedAs = norm.number;
      } catch (e) {
        const m = input_format === "epodoc" ? document_number.match(/^([A-Z]{2})(\d+)$/) : null;
        if (!(e instanceof OpsApiError) || e.status !== 404 || !m) throw e;
        let recovered: string | null = null;
        for (const kind of ["A1", "B2", "B1", "A2", "A", "B"]) {
          try {
            recovered = await client.getLegalStatus(`${m[1]}.${m[2]}.${kind}`, "docdb");
            resolvedAs = `${m[1]}.${m[2]}.${kind}`;
            break;
          } catch (inner) {
            if (isOpsInterruption(inner)) throw inner;
            // next kind
          }
        }
        if (!recovered) throw e;
        raw = recovered;
      }
      const events = parseLegalEvents(raw);

      // Derive a high-level status summary from event codes/descriptions
      const statusSummary = summarizeLegalStatus(events);

      // Filter events by category if requested
      let filteredEvents = events;
      if (event_types && event_types.length > 0) {
        const typeSet = new Set(event_types);
        filteredEvents = events.filter((e) => {
          const code = (e.eventCode ?? "").toUpperCase();
          const desc = (e.description ?? "").toLowerCase();
          if (typeSet.has("grant") && isGrantEvent(e)) return true;
          if (typeSet.has("refusal") && isRefusalEvent(e)) return true;
          if (typeSet.has("lapse") && (code === "PG25" || desc.includes("lapse") || desc.includes("ceased") || desc.includes("expired") || desc.includes("not in force"))) return true;
          if (typeSet.has("opposition") && (code.startsWith("OPP") || (desc.includes("opposition") && !desc.includes("no opposition")))) return true;
          if (typeSet.has("spc_pte") && isSpcEvent(e)) return true;
          if (typeSet.has("withdrawal") && (desc.includes("withdrawn") || desc.includes("withdrawal"))) return true;
          if (typeSet.has("abandonment") && (code === "STCB" || desc.includes("abandoned"))) return true;
          if (typeSet.has("fee_payment") && code === "PGFP") return true;
          return false;
        });
      }

      // Condensed mode: collapse PGFP fee payments into per-state summaries
      if (condensed) {
        const nonPgfp = filteredEvents.filter((e) => e.eventCode !== "PGFP");
        const pgfpByState = new Map<string, { latest: string; years: string[] }>();
        for (const e of filteredEvents) {
          if (e.eventCode !== "PGFP" || !e.refCountryCode) continue;
          const state = e.refCountryCode;
          const existing = pgfpByState.get(state);
          if (!existing || (e.date ?? "") > existing.latest) {
            pgfpByState.set(state, {
              latest: e.date ?? "",
              years: [...(existing?.years ?? []), e.yearOfFeePayment ?? ""].filter(Boolean),
            });
          } else {
            existing.years.push(e.yearOfFeePayment ?? "");
          }
        }
        const pgfpSummaries: LegalEvent[] = [...pgfpByState.entries()].map(([state, info]) => ({
          eventCode: "PGFP",
          description: `Annual fee paid — ${info.years.length} payments`,
          refCountryCode: state,
          date: info.latest,
          yearOfFeePayment: info.years.sort().join(","),
        }));
        filteredEvents = [...nonPgfp, ...pgfpSummaries].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      }

      return jsonResult({
        documentNumber: document_number,
        ...(resolvedAs !== document_number && { resolvedAs, note: `Resolved ${document_number} as ${resolvedAs} (docdb format).` }),
        statusSummary,
        totalEvents: events.length,
        filteredEvents: filteredEvents.length,
        ...(registerPromise && { register: await withRegisterDeadline(registerPromise, epNumber!) }),
        legalEvents: filteredEvents,
      }, { grounding: true });
    } catch (e) {
      return errorResult(e);
    }
  }
);
}
