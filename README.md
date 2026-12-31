# ops-patent-search

Unofficial MCP server for exploring patents via the [EPO Open Patent Services (OPS)](https://www.epo.org/en/searching-for-patents/data/web-services/ops) API. **Not affiliated with the EPO.** Covers the full global patent database (EP, US, WO, JP, CN, and more).

This is an **exploratory tool** — useful for quick searches, reading individual patents, checking legal status, and getting an initial sense of a technology area. It works well in Claude Desktop and other consumer MCP clients, but these environments have limited context windows and are subject to API rate limits, so results for broad queries will be incomplete.

For exhaustive patent landscape analysis, systematic FTO assessments, or large-scale prior art searches, use specialised frameworks designed for parallel retrieval and structured knowledge bases.

## Tools

| Tool | Description |
|---|---|
| `search_patents` | CQL search across title, abstract, applicant, inventor, IPC/CPC, dates, and forward citations. Supports auto-pagination for landscape searches. |
| `get_patent_details` | Title, abstract, applicants, inventors, classifications, dates, priorities. Batch mode up to 100 patents. |
| `get_patent_claims` | Paginated claims text. Auto-falls back to EP/WO family equivalent if needed. |
| `get_patent_description` | Paginated specification text. Same family fallback as claims. |
| `search_in_patent_text` | Keyword search within claims + description. Returns snippets with paragraph indexes for targeted reading. |
| `search_and_filter_fulltext` | Search, then keep only the hits whose claims or description actually contain your terms. One call instead of a search plus one full-text call per hit. |
| `get_patent_family` | INPADOC patent family members across jurisdictions. |
| `get_patent_legal_status` | Grant, opposition, lapse and withdrawal events, with a qualified status summary. Verify current rights with the relevant register. |
| `get_patent_citations` | Backward citations (prior art) split into patent and non-patent literature. |
| `search_google_patents` (optional) | Natural-language search ranked by relevance, for finding prior art starting points. Available when `SERPAPI_API_KEY` is set. |

## Setup

Requires Node.js 22 or newer.

### Claude Desktop bundle

Download the `.mcpb` asset from a [GitHub release](https://github.com/navisbio/OPS-patent-search-mcp/releases) that includes one, open it in Claude Desktop, and enter your EPO OPS Consumer Key and Secret when prompted. Version 1.1.2 introduces the downloadable bundle; older releases may have no attachment.

### Claude Code plugin

Set `PATENT_CONSUMER_KEY` and `PATENT_CONSUMER_SECRET_KEY` in the environment used to launch Claude Code, then run:

```text
/plugin marketplace add navisbio/OPS-patent-search-mcp
/plugin install ops-patent-search@ops-patent-search
```

The plugin includes the workflow skills below. Its launcher uses a local build when available; a fresh marketplace installation starts the matching published npm version automatically. Node.js and npm must be on your PATH. See the [Claude Code installation documentation](https://code.claude.com/docs/en/discover-plugins) for install scopes.

### Other MCP clients / manual configuration

1. Register at [developers.epo.org](https://developers.epo.org/) for a Consumer Key and Secret (free tier available).

2. Add to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "ops-patent-search": {
      "command": "npx",
      "args": ["-y", "ops-patent-search"],
      "env": {
        "PATENT_CONSUMER_KEY": "your_consumer_key",
        "PATENT_CONSUMER_SECRET_KEY": "your_consumer_secret"
      }
    }
  }
}
```

### Optional: relevance-ranked search

EPO OPS returns search results newest first and has no relevance ranking. Set `SERPAPI_API_KEY` next to the EPO credentials (or fill in the optional field of the Claude Desktop bundle) to add `search_google_patents`, which searches Google Patents through [SerpApi](https://serpapi.com/google-patents-api) from a plain-text description. Its results carry a `documentNumber` for the OPS tools, so hits can be verified against EPO data. Each call uses one search from your SerpApi quota.

Without the key the tool is not registered and nothing else changes.

## CQL query syntax

The `search_patents` tool uses EPO's [CQL (Contextual Query Language)](https://worldwide.espacenet.com/help?topic=smartsearch&locale=en_EP). Key fields:

`ta` (title+abstract), `ti` (title), `ab` (abstract), `pa` (applicant), `in` (inventor), `cl` (IPC+CPC), `ic` (IPC), `cpc` (CPC), `pd` (publication date), `pn` (publication number), `ct` (forward citations).

Operators: `AND`, `OR`, `NOT` (uppercase). Wildcards: `*` (right truncation, on `ta`/`ti`/`ab`/`pa`/`in` only).

```
ta="CRISPR" AND pd>=2023
pa="Novartis*" AND ta="cancer" AND ic="A61K"
ta="antibody drug conjugate" AND pa="Roche*"
ct="EP3750919"
```

> `txt=` is the only CQL index that reaches claims and description text; OPS rejects `claims=`, `desc=`, `ftxt=` and `extftxt=`. `txt=` accepts `*` truncation and `prox/distance<=n`, but it is noisy. Use `ta=` for precise filtering, then `search_in_patent_text` to check how a specific patent uses a term. OPS returns one publication per patent family, so `totalCount` counts families.

## Examples

```
Search for CRISPR patents by the Broad Institute since 2020 and summarise the top 5.
```
```
Is EP3750919 currently in force? Check its legal status.
```
```
Find prior art on antibody-drug conjugates targeting HER2 by Roche. Search the most relevant result for 'linker' and summarise the key claims.
```

## Skills (Claude Code plugin)

When installed as a Claude Code plugin, guided workflow skills become available. These provide structured starting points for common patent tasks — but keep in mind this is an exploratory tool, not a substitute for professional patent search platforms.

| Skill | Description |
|---|---|
| **Prior Art Search** | Guided CQL query construction, result triage, keyword search in full text |
| **Patent Landscape** | Sample-based overview of a technology area — top applicants, filing trends, classification clusters |
| **FTO Analysis** | Spot-check in-force patents and map claims against product features (not exhaustive) |
| **Citation Network** | Explore backward/forward citations and identify key patents in a citation chain |
| **LOE Analysis** | Look up patent family coverage, legal status, and expiry timelines for a compound |

## Development

### Rate limits

The server retries rate-limited OPS requests (HTTP 403/429) with backoff, honoring
`Retry-After` in seconds or as an HTTP date. Each request gets at most two retries,
within the tool time budget (55 seconds by default; `OPS_TOOL_TIMEOUT_MS` overrides
it). The server remembers the cooldown across tool calls. If the wait exceeds 15 seconds or cannot fit
in the next call's budget while reserving time for a request, it returns a rate-limit error without sending another
OPS request.

Agents receive `error: "rate_limited"`, `retryable: true`, `retryAfterSeconds`, and
`retryAttempts` on rate-limit errors. Interrupted multi-step searches preserve
retrieved results and return `partial: true`, `rateLimit`, and `isError: true`.
Unchecked sections and documents are unknown; zero matches in partial results do
not establish absence. Wait for the reported delay before retrying, preserve
partial results, and avoid parallel calls. Successful calls that waited or retried
include `_retry` activity; `_throttle` reports OPS quota headers when available.
OPS also reports service load and request limits in `X-Throttling-Control`.
Following [EPO guidance, section 2.3.3](https://link.epo.org/web/searching-for-patents/data/en-ops-v3.2-documentation-version-1.3.20.pdf),
the server retains the most restrictive observations for 60 seconds and paces
search, retrieval, family, and legal requests. `_throttle.quota` reports
`requestLimit` (requests per 60 seconds), not remaining quota. Overload is surfaced
as a warning even when the service colour is green; successful results remain
valid. Zero search results under overload include a suggestion to confirm later,
a precaution rather than evidence that the result is incorrect.

Preventive waits over 15 seconds, or waits that cannot fit the tool budget with
room for the next request, return `error: "ops_deferred"`, `requestSent: false`,
and `retryAfterSeconds`. This is a local deferral, not an HTTP 403/429 failure.
Interrupted multi-step calls retain results and include `partial: true`, `deferred`,
and `isError: true`. Search pagination supplies a `continuation` query and
`range_start`, `range_end`, and `auto_paginate: false`; use these arguments to resume. For searches split
by year, that continuation covers the interrupted year; subsequent years still
need review. Full-text filters list `remainingDocuments` for individual text
searches; rerunning the filter starts over. Array payloads retain their format
and receive metadata in a separate MCP text content block.

Text searches with `section_filter` retrieve only the requested sections.

Text-search responses include `sectionStatus` for each requested section, with
availability, errors, language and the actual source publication. A missing,
empty or failed section is unknown. Filters distinguish `matched`, `nonMatches`
and `unknown`; `checked` counts documents with any readable text, while
`fullyChecked` counts those with every requested section. A family substitution
does not establish the original publication's claim scope. `remainingDocuments`
lists selected candidates to revisit after interrupted retrieval.

Full-text readers return `continuation: {offset, character_offset}`. Pass both
values into the next call to resume, including the unread part of a paragraph.
`continuation: null` means the end; `nextOffset` and `nextCharacterOffset` also
expose the cursor separately.

### Commands

```bash
npm install
npm run build              # Compile TypeScript → dist/
npm run check              # Type checking and unused-code checks
npm run test:unit          # Offline regression tests (no credentials needed)
npm test                   # Rebuild bundle, load .env, then run live integration tests
npm run release:check      # Build both entry points, check metadata, startup and package contents
```

**Workflow integration tests** (live API, deterministic assertions on multi-tool workflows):
```bash
npm run test:scenarios
```

**Agent bench** (an AI agent works through realistic patent tasks against the live API, and the result is graded):
```bash
./smoketest/run-claude.sh                          # all scenarios, Claude Code as the agent
./smoketest/run-claude.sh basic-search             # one scenario
SMOKETEST_MODEL=sonnet ./smoketest/run-claude.sh   # pick the agent model (default: CLI default)
python3 smoketest/run-codex.py                     # same catalog, Codex as the agent
```

The bench is how this server was improved. `smoketest/scenarios.json` holds nine tasks a patent analyst would actually ask (prior art search, FTO check, LOE timeline, citation network, landscape). Each scenario is one agent session in three messages: do the task with the MCP tools, re-query the database to verify every patent number and entity the report cited, then critique the tools. Results land in `smoketest/results/<timestamp>[_model]/` as `.task.txt`, `.hallucination.txt`, and `.feedback.txt` per scenario. The agent runs from a scratch directory outside the repo so the repo's own `.mcp.json` is not loaded a second time as a project server.

The critique is a bug-report generator, not the measure of quality. Three things measure the result, none of them the agent's own opinion: ground-truth assertions per scenario (`smoketest/grade.py`), a separate judge model that scores each report from the tool log and can compare two runs pairwise (`smoketest/judge.py`), and a findings index that tracks which issues recur across runs (`smoketest/findings.py`). Two scenarios are hold-outs whose critiques are never collected. A person reviews each proposed fix list before code changes. The fix protocol, from reproduce-before-fix to marking a finding resolved, is in [smoketest/README.md](smoketest/README.md).

**Run as Claude Code plugin (local dev):**
```bash
claude --plugin-dir /path/to/ops-patent-search
```

Run `npm install` and `npm run build` first when testing source changes. `.mcp.json` is the *plugin* server manifest: its `${CLAUDE_PLUGIN_ROOT}` path is only expanded when loaded as a plugin. Use `--plugin-dir` as above, or register a separate absolute-path server with `claude mcp add`.

### Release preparation

Run `npm run check`, `npm run test:unit`, `python3 smoketest/test-codex.py`,
`npm run release:check`, `npm audit --omit=dev`, and the live `npm test` with
credentials.

Keep `package.json`, `package-lock.json`, `manifest.json` and
`.claude-plugin/plugin.json` at the same version; the server version advertised over MCP is
read from `package.json`. Build the npm tarball with `npm pack` and create the
desktop archive after `npm run bundle` with:

```bash
mcpb pack . /path/to/ops-patent-search-1.1.2.mcpb
```

Inspect both archives before publishing. The npm package ships only `dist/`,
package metadata, the README and license; `.mcpbignore` allowlists desktop
bundle contents. Publish and verify the exact npm version before making the
matching plugin release available, then attach its `.mcpb` to the GitHub release.
Installation on a fresh machine must not depend on this repository's local build.

## Privacy

This server communicates only with the EPO OPS API (`ops.epo.org`) using your credentials. If you set `SERPAPI_API_KEY`, `search_google_patents` also sends its query and filters to SerpApi (`serpapi.com`). Consider this before describing an unpublished invention.

## License

MIT
