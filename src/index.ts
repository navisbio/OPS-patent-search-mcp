#!/usr/bin/env node
/**
 * Patent Search MCP Server
 *
 * Patent search and retrieval via EPO Open Patent Services (OPS) API.
 * Designed for agentic use: keyword search + paginated reading prevent
 * dumping large patent texts into context.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { EpoClient } from "./epo-client.js";
import { registerSearchPatents } from "./tools/search-patents.js";
import { registerGetPatentDetails } from "./tools/get-patent-details.js";
import { registerGetPatentClaims, registerGetPatentDescription } from "./tools/fulltext.js";
import { registerSearchInPatentText } from "./tools/search-in-patent-text.js";
import { registerSearchAndFilterFulltext } from "./tools/search-and-filter.js";
import { registerGetPatentFamily } from "./tools/get-patent-family.js";
import { registerGetPatentLegalStatus } from "./tools/get-patent-legal-status.js";
import { registerGetPatentCitations } from "./tools/get-patent-citations.js";
import { registerSearchGooglePatents } from "./tools/search-google-patents.js";

const VERSION: string = require("../package.json").version;

const CONSUMER_KEY = process.env.PATENT_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.PATENT_CONSUMER_SECRET_KEY;

if (!CONSUMER_KEY || !CONSUMER_SECRET) {
  console.error(
    "Missing PATENT_CONSUMER_KEY or PATENT_CONSUMER_SECRET_KEY environment variables"
  );
  process.exit(1);
}

const client = new EpoClient(CONSUMER_KEY, CONSUMER_SECRET);

const server = new McpServer({
  name: "ops-patent-search",
  version: VERSION,
});

registerSearchPatents(server, client);
registerGetPatentDetails(server, client);
registerGetPatentClaims(server, client);
registerGetPatentDescription(server, client);
registerSearchInPatentText(server, client);
registerSearchAndFilterFulltext(server, client);
registerGetPatentFamily(server, client);
registerGetPatentLegalStatus(server, client);
registerGetPatentCitations(server, client);

// Optional: without a key the tool is not offered and only EPO OPS is contacted.
const SERPAPI_API_KEY = process.env.SERPAPI_API_KEY?.trim();
if (SERPAPI_API_KEY) registerSearchGooglePatents(server, SERPAPI_API_KEY);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`Patent Search MCP server v${VERSION} running on stdio`);
}

main().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
