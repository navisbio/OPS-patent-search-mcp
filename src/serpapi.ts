/**
 * Google Patents search through SerpApi. Optional: used only when SERPAPI_API_KEY is set.
 *
 * SerpApi takes its key as a query parameter, so the request URL is a secret:
 * redirects are refused, and fetch errors are replaced rather than wrapped.
 */

const SEARCH_URL = "https://serpapi.com/search.json";
const REQUEST_TIMEOUT_MS = 30_000;

export interface GooglePatentsResult {
  publication_number?: string;
  title?: string;
  snippet?: string;
  assignee?: string;
  inventor?: string;
  priority_date?: string;
  filing_date?: string;
  publication_date?: string;
  grant_date?: string;
  patent_link?: string;
}

interface GooglePatentsResponse {
  error?: string;
  search_metadata?: { status?: string };
  search_information?: { organic_results_state?: string; total_results?: number };
  organic_results?: GooglePatentsResult[];
  serpapi_pagination?: { next?: string };
}

/** Upstream error text may echo the key as sent, percent-encoded or form-encoded. */
function redact(text: string, apiKey: string): string {
  const formEncoded = new URLSearchParams({ k: apiKey }).toString().slice(2);
  return [formEncoded, encodeURIComponent(apiKey), apiKey]
    .reduce((result, form) => result.replaceAll(form, "[redacted]"), text);
}

export async function searchGooglePatents(
  apiKey: string,
  params: Record<string, string | number | undefined>
): Promise<{ totalCount: number; results: GooglePatentsResult[]; hasNextPage: boolean }> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("engine", "google_patents");
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  url.searchParams.set("api_key", apiKey);

  let status: number;
  let body: string;
  try {
    const resp = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    status = resp.status;
    body = await resp.text();
  } catch (e) {
    // Deliberately no `cause`: it can carry the request URL.
    throw new Error(e instanceof Error && e.name === "TimeoutError"
      ? `SerpApi did not respond within ${REQUEST_TIMEOUT_MS / 1000} seconds.`
      : "SerpApi request failed (network error or refused redirect).");
  }

  let data: GooglePatentsResponse | null;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(`SerpApi returned HTTP ${status} with a body that is not JSON.`);
  }

  // A search without hits is HTTP 200 with an `error` string, like a failed search.
  const noHits = data?.search_metadata?.status === "Success"
    && data.search_information?.organic_results_state === "Fully empty"
    && String(data.error).includes("hasn't returned any results");
  if (status === 200 && noHits) return { totalCount: 0, results: [], hasNextPage: false };
  if (status !== 200 || data?.error || !Array.isArray(data?.organic_results) || data.search_metadata?.status === "Error") {
    throw new Error(`SerpApi search failed (HTTP ${status}): ${redact(String(data?.error ?? "unexpected response"), apiKey)}`);
  }

  return {
    totalCount: data.search_information?.total_results ?? data.organic_results.length,
    results: data.organic_results,
    hasNextPage: Boolean(data.serpapi_pagination?.next),
  };
}
