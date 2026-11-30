import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import type { EpoClient } from '../../src/epo-client.js';
import { parseSearchResults } from '../../src/parsers.js';
import { registerSearchPatents } from '../../src/tools/search-patents.js';

// OPS search returns one publication per DOCDB simple family, tagged with @family-id.
const page = (total: number, docs: [string, string, string][]) => JSON.stringify({ 'ops:world-patent-data': {
  'ops:biblio-search': { '@total-result-count': String(total), 'ops:search-result': {
    'exchange-documents': docs.map(([number, family, date]) => ({ 'exchange-document': { '@family-id': family, 'bibliographic-data': {
      'publication-reference': { 'document-id': { '@document-id-type': 'epodoc', 'doc-number': number, date } },
      'invention-title': { '@lang': 'en', $: 'Example' },
    } } })),
  } },
} });

function searchTool(search: (cql: string) => string) {
  let handler: any; let schema: any;
  registerSearchPatents({ registerTool(_name: string, config: any, fn: any) { schema = z.object(config.inputSchema); handler = fn; } } as any,
    { lastThrottle: null, timeRemaining: 50000, startToolCall() {}, search: async (cql: string) => search(cql) } as unknown as EpoClient);
  return async (args: object) => JSON.parse((await handler(schema.parse(args))).content[0].text);
}

test('search results carry the OPS family id', () => {
  const { results } = parseSearchResults(page(1, [['EP1000001', '123', '20230101']]));
  assert.equal(results[0].familyId, '123');
});

test('year decomposition counts a family once although each year returns a different member', async () => {
  // Family 1 has a WO publication in 2023 and an EP publication in 2024.
  const run = searchTool(cql => {
    if (cql.includes('20230101,20231231')) return page(2, [['WO2023000001', '1', '20230601'], ['EP2000001', '2', '20230601']]);
    if (cql.includes('20240101,20241231')) return page(2, [['EP3000001', '1', '20240601'], ['EP4000001', '3', '20240601']]);
    return page(2500, []);
  });
  const r = await run({ query: 'txt=example', auto_paginate: true, detail_level: 'compact', max_results: 100,
    published_after: '2023', published_before: '2024' });
  assert.equal(r.fetchedCount, 3);
  assert.deepEqual(r.results.map((x: any) => x.familyId), ['1', '2', '3']);
  assert.equal(r.results[0].publicationNumber, 'WO2023000001');
  assert.match(r.note, /3 of 2500 families/);
});
