import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerSearchGooglePatents } from '../../src/tools/search-google-patents.js';

// Differs raw, percent-encoded (%20) and form-encoded (+).
const KEY = 'k/e y+1';
const KEY_FORMS = [KEY, 'k%2Fe%20y%2B1', 'k%2Fe+y%2B1'];
const success = { search_metadata: { status: 'Success' } };

async function call(t: TestContext, reply: () => Response, args: object = { query: 'light-activated gene editing' }) {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => reply());
  const server = new McpServer({ name: 'test-ops', version: '1.0.0' });
  registerSearchGooglePatents(server, KEY);
  const agent = new Client({ name: 'test-agent', version: '1.0.0' });
  const [agentTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport); await agent.connect(agentTransport);
  try {
    const result: any = await agent.callTool({ name: 'search_google_patents', arguments: { ...args } });
    return { result, calls: fetchMock.mock.calls.map(c => c.arguments as unknown as [URL, RequestInit]) };
  } finally { await agent.close(); await server.close(); }
}

test('sends a relevance-ranked google_patents request and maps results to OPS numbers', async t => {
  const { result, calls } = await call(t, () => Response.json({
    ...success,
    search_information: { total_results: 42 },
    organic_results: [
      { publication_number: 'US20230233694A1', title: 'Editing', snippet: 'A light-activated…', assignee: 'Example Corp',
        inventor: 'A. Inventor', priority_date: '2020-01-02', filing_date: '2021-01-02', publication_date: '2023-07-27',
        patent_link: 'https://patents.google.com/patent/US20230233694A1/en' },
      { publication_number: 'EP3750919B1', title: 'Granted' },
    ],
    serpapi_pagination: { next: 'https://serpapi.com/search.json?page=3' },
  }), { query: 'light-activated gene editing', country: 'EP,US', published_after: '2020', published_before: '20231231', page: 2 });

  assert.equal(calls.length, 1);
  const [url, init] = calls[0];
  assert.equal(url.origin + url.pathname, 'https://serpapi.com/search.json');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    engine: 'google_patents', q: 'light-activated gene editing', country: 'EP,US',
    after: 'publication:20200101', before: 'publication:20231231', num: '10', page: '2', api_key: KEY,
  });
  assert.equal(init.redirect, 'error');

  const d = JSON.parse(result.content[0].text);
  assert.equal(d.totalCount, 42); assert.equal(d.returnedCount, 2); assert.equal(d.nextPage, 3);
  assert.equal(d.results[0].publicationNumber, 'US20230233694A1');
  assert.equal(d.results[0].documentNumber, 'US2023233694A1');
  assert.equal(d.results[0].priorityDate, '2020-01-02');
  assert.equal(d.results[1].documentNumber, 'EP3750919B1');
  assert.match(result.content[1].text, /GROUNDING/);
});

test('a search without hits is an empty result, not an error', async t => {
  const { result } = await call(t, () => Response.json({
    ...success,
    search_information: { organic_results_state: 'Fully empty' },
    error: "Google hasn't returned any results for this query.",
  }));
  assert.equal(result.isError, undefined);
  const d = JSON.parse(result.content[0].text);
  assert.equal(d.totalCount, 0); assert.deepEqual(d.results, []);
});

for (const [name, reply, expected] of [
  ['an error reported with HTTP 200', () => Response.json({ ...success, error: 'Unsupported value' }), /Unsupported value/],
  ['an empty state with an unrelated error', () => Response.json({ ...success,
    search_information: { organic_results_state: 'Fully empty' }, error: 'Backend unavailable' }), /Backend unavailable/],
  ['a failed search', () => Response.json({ search_metadata: { status: 'Error' }, organic_results: [] }), /HTTP 200/],
  ['a failed search marked empty', () => Response.json({ search_metadata: { status: 'Error' },
    search_information: { organic_results_state: 'Fully empty' }, error: 'Search failed' }), /Search failed/],
  ['a response without results or an empty state', () => Response.json(success), /unexpected response/],
  ['a rejected key', () => Response.json({ error: `Invalid API key: ${KEY_FORMS.join(' ')}` }, { status: 401 }), /HTTP 401.*Invalid API key: \[redacted\]/],
  ['a body that is not JSON', () => new Response('<html>', { status: 502 }), /HTTP 502/],
  ['a network failure', () => { throw new TypeError(`fetch failed ${KEY_FORMS.join(' ')}`, { cause: new Error(KEY) }); }, /request failed/],
  ['a timeout', () => { throw new DOMException('aborted', 'TimeoutError'); }, /30 seconds/],
] as const) {
  test(`${name} is a tool error that does not disclose the key`, async t => {
    const { result } = await call(t, reply);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, expected);
    for (const form of KEY_FORMS) assert.ok(!JSON.stringify(result).includes(form));
  });
}

test('blank queries and malformed dates are rejected before a search is spent', async t => {
  for (const args of [{ query: ' ' }, { query: 'x', published_after: '2023-01-01' }]) {
    const { result, calls } = await call(t, () => Response.json(success), args);
    assert.equal(result.isError, true); assert.equal(calls.length, 0);
    t.mock.restoreAll();
  }
});
