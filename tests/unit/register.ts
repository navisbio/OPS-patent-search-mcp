import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRegister } from '../../src/parsers.js';
import { registerGetPatentLegalStatus, registerNumber } from '../../src/tools/get-patent-legal-status.js';
import { OpsApiError, type EpoClient } from '../../src/epo-client.js';

// Shapes and values taken from OPS register/publication/epodoc/<n>/biblio,procedural-steps (JSON).
const step = (code: string, phase: string, text: unknown, dates: [string, string][], extra: object = {}) => ({
  '@id': `STEP_${code}`, '@procedure-step-phase': phase,
  'reg:procedural-step-code': { $: code },
  'reg:procedural-step-text': text,
  ...(dates.length && {
    'reg:procedural-step-date': dates.map(([t, d]) => ({ '@step-date-type': t, 'reg:date': { $: d } })),
  }),
  ...extra,
});
const desc = (s: string) => ({ '@step-text-type': 'STEP_DESCRIPTION', $: s });

const register = (status: string, steps: unknown[]) => JSON.stringify({ 'ops:world-patent-data': { 'ops:register-search': {
  'reg:register-documents': { 'reg:register-document': {
    '@status': status,
    'reg:ep-patent-statuses': { 'reg:ep-patent-status': { '@status-code': '7', $: status } },
    'reg:bibliographic-data': { 'reg:application-reference': [
      { 'reg:document-id': { 'reg:country': { $: 'EP' }, 'reg:doc-number': { $: '08768485' }, 'reg:date': { $: '20080613' } } },
      { 'reg:document-id': { 'reg:country': { $: 'WO' }, 'reg:doc-number': { $: 'WO2008US07463' } } },
    ] },
    'reg:procedural-data': { 'reg:procedural-step': steps },
  } },
} } });

const granted = register('No opposition filed within time limit', [
  step('RFEE', 'undefined', [desc('Renewal fee payment'), { '@step-text-type': 'YEAR', $: '03' }], [['DATE_OF_PAYMENT', '20100331']]),
  step('EXAM_PCT', 'entry-regional-phase', desc('Payment of the fee for examination'), [['DATE_OF_PAYMENT', '20100118']]),
  step('EXRE', 'examination', desc('Communication from the examining division'),
    [['DATE_OF_DISPATCH', '20110718'], ['DATE_OF_REPLY', '20111121']], { 'reg:time-limit': { '@time-limit-unit': 'months', $: '04' } }),
  step('EXRE', 'examination', desc('Communication from the examining division'),
    [['DATE_OF_DISPATCH', '20100602'], ['DATE_OF_REPLY', '20101209']], { 'reg:time-limit': { '@time-limit-unit': 'months', $: '06' } }),
  step('PREX', 'international-examination', desc('Preliminary examination - PCT II'), [['DATE_OF_REQUEST', '20100602']]),
  step('EXPT', 'examination', [desc('Extension of the patent'), { '@step-text-type': 'Extension states', $: 'AL' }], []),
  step('ORAL', 'examination', desc('Oral proceedings'), [['DATE_OF_CANCELLATION', '20130215']]),
  step('IGRA', 'examination', desc('Intention to grant the patent'), [['DATE_OF_DISPATCH', '20130408']]),
  step('IGRE', 'examination', desc('DISSAPPROVAL_OF_COMMUNICATION_OF_INTENTION_TO_GRANT_PATENT'), [['DATE_OF_REPLY', '20130603']]),
  step('OBSO', 'opposition', desc('Invitation to proprietor to file observations on the notice of opposition'),
    [['DATE_OF_DISPATCH', '20140802'], ['DATE_OF_REPLY', '20150213']], { 'reg:time-limit': { '@time-limit-unit': 'months', $: 'M06' } }),
  step('PROL', 'examination', [desc('Language of the procedure'), { '@step-text-type': 'procedure language', $: 'en' }], []),
]);

test('register status, application number and documents link are extracted', () => {
  const r = parseRegister(granted)!;
  assert.equal(r.currentStatus, 'No opposition filed within time limit');
  assert.equal(r.applicationNumber, 'EP08768485');
  assert.equal(r.documentsUrl, 'https://register.epo.org/application?number=EP08768485&tab=doclist&lng=en');
});

test('prosecution keeps examination and opposition steps in date order and drops fees, PCT and bookkeeping', () => {
  const r = parseRegister(granted)!;
  assert.deepEqual(r.prosecution.map(s => s.code), ['EXRE', 'EXRE', 'ORAL', 'IGRA', 'IGRE', 'OBSO']);
  assert.equal(r.examinationCommunications, 2);
  assert.deepEqual(r.prosecution[0], {
    code: 'EXRE', description: 'Communication from the examining division', phase: 'examination',
    dates: { dispatch: '20100602', reply: '20101209' }, timeLimit: '6 months',
  });
  assert.deepEqual(r.prosecution[2].dates, { cancellation: '20130215' });
  assert.equal(r.prosecution[5].timeLimit, '6 months');
});

test('additional step text is kept as detail', () => {
  const r = parseRegister(register('The application is deemed to be withdrawn', [
    step('ADWI', 'examination', [desc('Application deemed to be withdrawn'),
      { '@step-text-type': 'STEP_DESCRIPTION_NAME', $: 'fee for grant / fee for printing not paid in' }],
      [['DATE_EFFECTIVE', '20110916'], ['DATE_OF_DISPATCH', '20111024']]),
  ]))!;
  assert.equal(r.currentStatus, 'The application is deemed to be withdrawn');
  assert.equal(r.prosecution[0].detail, 'fee for grant / fee for printing not paid in');
  assert.deepEqual(r.prosecution[0].dates, { effective: '20110916', dispatch: '20111024' });
});

test('empty register response parses to null', () => {
  assert.equal(parseRegister(JSON.stringify({ 'ops:world-patent-data': {} })), null);
});

test('register lookups only for EP numbers, from epodoc or docdb input', () => {
  assert.equal(registerNumber('EP2170959'), 'EP2170959');
  assert.equal(registerNumber('EP2170959B1'), 'EP2170959');
  assert.equal(registerNumber('EP.2170959.B1'), 'EP2170959');
  assert.equal(registerNumber('ep 2170959'), 'EP2170959');
  assert.equal(registerNumber('US8000000'), null);
  assert.equal(registerNumber('WO2008156712'), null);
});

const legalRaw = JSON.stringify({ 'ops:world-patent-data': { 'ops:patent-family': { 'ops:family-member': {
  'ops:legal': [{ '@code': '17Q', '@desc': 'FIRST EXAMINATION REPORT DESPATCHED', 'ops:L001EP': 'EP', 'ops:L007EP': '20100707' }],
} } } });

async function callTool(args: object, getRegister: (n: string) => Promise<string>) {
  let handler: any;
  const calls: string[] = [];
  registerGetPatentLegalStatus({ registerTool(_n: string, _s: unknown, h: any) { handler = h; } } as any,
    { startToolCall() {}, lastThrottle: null, getLegalStatus: async () => legalRaw,
      getRegister: (n: string) => { calls.push(n); return getRegister(n); } } as unknown as EpoClient);
  const response = await handler({ input_format: 'epodoc', condensed: false, include_register: true, ...args });
  return { response, data: JSON.parse(response.content[0].text), calls };
}

test('legal-status tool adds register data for EP numbers', async () => {
  const { data, calls } = await callTool({ document_number: 'EP2170959' }, async () => granted);
  assert.deepEqual(calls, ['EP2170959']);
  assert.equal(data.register.currentStatus, 'No opposition filed within time limit');
  assert.equal(data.register.examinationCommunications, 2);
  assert.match(data.register.documentsNote, /not available via OPS/);
  assert.equal(data.legalEvents.length, 1);
});

test('register failures never fail the legal-status tool', async () => {
  for (const [error, reason] of [
    [new OpsApiError(404, 'not found'), /No EP Register record/],
    [new Error('socket hang up'), /lookup failed: socket hang up/],
  ] as const) {
    const { response, data } = await callTool({ document_number: 'EP2170959' }, async () => { throw error; });
    assert.equal(response.isError, undefined);
    assert.match(data.register.unavailable, reason);
    assert.equal(data.legalEvents.length, 1);
  }
});

test('no register request for non-EP numbers or when switched off', async () => {
  for (const args of [{ document_number: 'US8000000' }, { document_number: 'EP2170959', include_register: false }]) {
    const { data, calls } = await callTool(args, async () => granted);
    assert.deepEqual(calls, []);
    assert.equal(data.register, undefined);
  }
});
