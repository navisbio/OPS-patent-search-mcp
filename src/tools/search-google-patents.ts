import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createHelpers } from "../helpers.js";
import { searchGooglePatents } from "../serpapi.js";

const dateParam = z.string().regex(/^\d{4}(\d{4})?$/, 'Use "YYYYMMDD" or "YYYY"').optional();

/** Google pads US application serials to seven digits (US20230233694A1); OPS uses six (US2023233694A1). */
const toOpsNumber = (publicationNumber: string) =>
  publicationNumber.replace(/^US(\d{4})0(\d{6})([A-Z]\d?)$/, "US$1$2$3");

export function registerSearchGooglePatents(server: McpServer, apiKey: string) {
  // OPS throttle and load notices do not apply to results from another service.
  const { errorResult, jsonResult } = createHelpers({ lastThrottle: null });

server.registerTool(
  "search_google_patents",
  {
    description: `Search Google Patents with a natural-language query. Results are ranked by relevance.

IMPORTANT — LEGAL: Only present data returned by this tool. Never fabricate or guess patent metadata. Always include publication numbers when citing results.

Use this to find starting points for a prior art search from a description of the invention: search_patents (EPO OPS) needs CQL terms and returns the newest publications first, so the closest match can be far down its list. Use search_patents for exact field queries, classification searches, counts, forward citations and landscapes.

The query is plain text, not CQL. One or two sentences naming the technical features work better than a full specification.

Each result has two numbers: publicationNumber as Google Patents prints it, and documentNumber in the form the OPS tools accept. Pass documentNumber to get_patent_details, search_in_patent_text or get_patent_claims to verify a hit before relying on it. The snippet is an excerpt chosen by Google, not the abstract or a claim. totalCount is an estimate.

Each call uses one search from the user's SerpApi quota.`,
    inputSchema: {
      query: z.string().trim().min(1).describe('Natural-language query, e.g. "bispecific antibody that binds PD-1 and LAG-3 for treating solid tumours"'),
      assignee: z.string().optional().describe("Restrict to an assignee. Separate several with commas."),
      inventor: z.string().optional().describe("Restrict to an inventor. Separate several with commas."),
      country: z.string().optional().describe('Restrict to publication offices, comma-separated, e.g. "EP,US,WO"'),
      status: z.enum(["GRANT", "APPLICATION"]).optional().describe("Restrict to granted patents or to applications"),
      published_after: dateParam.describe('Earliest publication date, e.g. "20230101" or "2023"'),
      published_before: dateParam.describe('Latest publication date, e.g. "20241231" or "2024"'),
      num_results: z.number().int().min(10).max(100).default(10).describe("Results per page (10-100)"),
      page: z.number().int().min(1).default(1).describe("Page number"),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ query, assignee, inventor, country, status, published_after, published_before, num_results, page }) => {
    try {
      const { totalCount, results, hasNextPage } = await searchGooglePatents(apiKey, {
        q: query,
        assignee,
        inventor,
        country,
        status,
        after: published_after && `publication:${published_after.padEnd(8, "0101")}`,
        before: published_before && `publication:${published_before.padEnd(8, "1231")}`,
        num: num_results,
        page,
      });
      return jsonResult({
        source: "Google Patents via SerpApi",
        totalCount,
        returnedCount: results.length,
        ...(hasNextPage && { nextPage: page + 1 }),
        results: results.map((r) => ({
          publicationNumber: r.publication_number,
          documentNumber: r.publication_number && toOpsNumber(r.publication_number),
          title: r.title,
          snippet: r.snippet,
          assignee: r.assignee,
          inventor: r.inventor,
          priorityDate: r.priority_date,
          filingDate: r.filing_date,
          publicationDate: r.publication_date,
          grantDate: r.grant_date,
          url: r.patent_link,
        })),
      }, { grounding: true });
    } catch (e) {
      return errorResult(e);
    }
  }
);
}
