import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2143 (ADR-639, epic MUT-2133): the delivery note (תעודת משלוח, code 200) over the routes, on the memory store. Its own
 * series (200-0001), quantity and unit lines with optional prices, an optional exit time, no allocation, no money (no Owed,
 * no Received, never To issue), cancelled by a record (CX), the Document types switch with the offers of Basel's pick C,
 * the type suggestion and its prefill. Dark behind DELIVERY_NOTES.
 */
const ISSUER = { legalName: 'Sheep Farm', vatId: '123456782', dealerType: 'LICENSED', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const NOTE_LINES = [
  { description: 'Awassi ram', kind: 'GOODS', quantity: '12', unit: 'head' },
  { description: 'Feed', kind: 'GOODS', quantity: '486.5', unit: 'kg' },
];

function harness(options: { deliveryNotes?: boolean } = {}) {
  return issuingHarness({ store: new MemoryLedgerStore(), deliveryNotes: options.deliveryNotes ?? true });
}

async function world(h: AccountantHarness, issuer: Record<string, unknown> = ISSUER) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Farm');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(issuer, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Brothers Butchery' }, { ...on, ...idem() })));
  const post = (path: string, body: Record<string, unknown>, key = idem()) => h.app.request(path, json(body, { ...on, ...key }));
  const noteBody = (over: Record<string, unknown> = {}) => ({ docType: 'DELIVERY_NOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: customer.id, lines: NOTE_LINES, ...over });
  const issueNote = (over: Record<string, unknown> = {}) => post('/v1/issued-documents', noteBody(over));
  const rules = async () => (await read(await h.app.request('/v1/issuing/rules', { headers: on }))).rules;
  const setSwitch = (on2: boolean | null) => h.app.request('/v1/issuing/settings', json({ documentTypes: { DELIVERY_NOTE: on2 } }, on, 'PATCH'));
  return { owner, profileId, on, customerId: customer.id as string, post, noteBody, issueNote, rules, setSwitch };
}

describe('issuing a delivery note (MUT-2143)', () => {
  it('takes 200-0001 in its own series, with units, an exit time, no prices, no totals, no allocation and no money', async () => {
    const h = harness();
    const w = await world(h);
    const res = await w.issueNote({ exitTime: "05:40" });
    expect(res.status).toBe(201);
    const note = await read(res);
    expect(note).toMatchObject({ docType: 'DELIVERY_NOTE', number: 1, displayNumber: '200-0001', exitTime: '05:40', allocationNumber: null, receivableId: null, paymentId: null, settlement: null, settled: null, outstanding: null, gross: '0.00', vat: '0.00' });
    expect(note.deliveryNote).toEqual({ pricesShown: false, status: 'ISSUED', cancellation: null, notForInvoice: false });
    expect(note.lines.map((l: { quantity: string; unit: string; unitPrice: string }) => [l.quantity, l.unit, l.unitPrice])).toEqual([['12', 'head', '0.00'], ['486.5', 'kg', '0.00']]);
    // Its own series: a tax invoice still starts at 1.
    const invoice = await read(await w.post('/v1/issued-documents', w.noteBody({ docType: 'TAX_INVOICE', lines: [{ description: 'Ram', kind: 'GOODS', quantity: '1', unitPrice: '100.00' }] })));
    expect(invoice.number).toBe(1);
    expect((await read(await w.issueNote())).displayNumber).toBe('200-0002');
    // Nothing owed and nothing due: only the tax invoice's Owed exists.
    const owed = await read(await h.app.request(`/v1/receivables?customerId=${w.customerId}`, { headers: w.on }));
    expect(owed.items).toHaveLength(1);
    const payments = await read(await h.app.request(`/v1/payments?customerId=${w.customerId}`, { headers: w.on }));
    expect(payments.items ?? []).toHaveLength(0);
  });

  it('prints prices when given (a total, never VAT), still posting nothing', async () => {
    const h = harness();
    const w = await world(h);
    const note = await read(await w.issueNote({ lines: [{ description: 'Awassi ram', kind: 'GOODS', quantity: '2', unit: 'head', unitPrice: '1200.00' }] }));
    expect(note).toMatchObject({ gross: '2400.00', vat: '0.00', vatRateBasisPoints: 0, receivableId: null });
    expect(note.deliveryNote.pricesShown).toBe(true);
    const owed = await read(await h.app.request(`/v1/receivables?customerId=${w.customerId}`, { headers: w.on }));
    expect(owed.items).toHaveLength(0);
  });

  it('an exempt dealer issues delivery notes too (a farmer may be either)', async () => {
    const h = harness();
    const w = await world(h, { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' });
    expect((await w.issueNote()).status).toBe(201);
  });

  it('refuses a unit, an exit time or a missing price on any other type, and a note with no customer or from an entry', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = (over: Record<string, unknown>) => w.post('/v1/issued-documents', w.noteBody({ docType: 'TAX_INVOICE', ...over }));
    expect((await read(await invoice({ lines: [{ description: 'Ram', kind: 'GOODS', quantity: '1', unitPrice: '100.00', unit: 'head' }] }))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'unit' });
    expect((await read(await invoice({ exitTime: '05:40', lines: [{ description: 'Ram', kind: 'GOODS', quantity: '1', unitPrice: '100.00' }] }))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'exitTime' });
    expect((await read(await invoice({ lines: [{ description: 'Ram', kind: 'GOODS', quantity: '1' }] }))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'unitPrice' });
    expect((await read(await w.issueNote({ customerId: undefined }))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'customerId' });
    expect((await w.issueNote({ exitTime: '25:00' })).status).toBe(422);
    expect((await read(await w.issueNote({ lines: [{ description: 'Ram', kind: 'GOODS', quantity: '0', unit: 'head' }] }))).error.details.reason).toBe('QUANTITY_INVALID');
  });

  it('is cancelled by a record (CX series); its number stays used', async () => {
    const h = harness();
    const w = await world(h);
    const note = await read(await w.issueNote());
    const res = await w.post(`/v1/issued-documents/${note.id}/cancel`, { reason: 'Load returned' });
    expect(res.status).toBe(200);
    const cancelled = await read(res);
    expect(cancelled.deliveryNote).toMatchObject({ status: 'CANCELLED', cancellation: { number: 1, displayNumber: 'CX-0001', reason: 'Load returned' } });
    expect((await read(await w.post(`/v1/issued-documents/${note.id}/cancel`, {}))).error.details.reason).toBe('ALREADY_CANCELLED');
    expect((await read(await w.issueNote())).displayNumber).toBe('200-0002');
    const pdf = await h.app.request(`/v1/issued-documents/${note.id}/pdf`, { headers: w.on });
    expect(pdf.headers.get('content-type')).toContain('application/pdf');
  });

  it('renders its PDF (with and without prices)', async () => {
    const h = harness();
    const w = await world(h);
    for (const over of [{ exitTime: '05:40' }, { lines: [{ description: 'Awassi ram', kind: 'GOODS', quantity: '2', unit: 'head', unitPrice: '1200.00' }] }]) {
      const note = await read(await w.issueNote(over));
      const pdf = await h.app.request(`/v1/issued-documents/${note.id}/pdf`, { headers: w.on });
      expect(pdf.status).toBe(200);
      expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
    }
  });

  it('is in the uniform file (one document), counted with zero amounts', async () => {
    const h = harness();
    const w = await world(h);
    await w.issueNote({ lines: [{ description: 'Awassi ram', kind: 'GOODS', quantity: '2', unit: 'head', unitPrice: '1200.00' }] });
    const res = await h.app.request('/v1/issuing/uniform-file?from=2026-01-01&to=2026-11-06', { headers: w.on });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-uniform-file-documents')).toBe('1');
  });
});

describe('the Document types switch and the offers (MUT-2143, pick C)', () => {
  it('a new business: on, behind More types; issuing one turns it into a chip', async () => {
    const h = harness();
    const w = await world(h);
    const rules = await w.rules();
    expect(rules.documentTypeSettings).toEqual([{ type: 'DELIVERY_NOTE', enabled: true, source: 'INFERRED', offer: 'MORE' }]);
    expect(rules.dealerTypes.find((d: { value: string }) => d.value === 'LICENSED').issues).toContain('DELIVERY_NOTE');
    expect(rules.documentTypes.find((t: { type: string }) => t.type === 'DELIVERY_NOTE')).toMatchObject({ pricesOptional: true, hasUnit: true, hasExitTime: true, needsCustomer: true, vatBearing: false });
    await w.issueNote();
    expect((await w.rules()).documentTypeSettings[0]).toMatchObject({ enabled: true, offer: 'CHIP', source: 'INFERRED' });
  });

  it('proven services: hidden, refused, never suggested; the owner turns it on and it is a chip', async () => {
    const h = harness();
    const w = await world(h);
    for (let i = 0; i < 5; i += 1) await w.post('/v1/issued-documents', w.noteBody({ docType: 'TAX_INVOICE', lines: [{ description: 'Advice', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] }));
    const hidden = await w.rules();
    expect(hidden.documentTypeSettings[0]).toEqual({ type: 'DELIVERY_NOTE', enabled: false, source: 'INFERRED', offer: 'HIDDEN' });
    expect(hidden.documentTypes.map((t: { type: string }) => t.type)).not.toContain('DELIVERY_NOTE');
    expect((await read(await w.issueNote())).error.details).toMatchObject({ reason: 'DOCUMENT_TYPE_OFF', field: 'docType' });
    const settings = await read(await w.setSwitch(true));
    expect(settings.documentTypeSettings).toEqual([{ type: 'DELIVERY_NOTE', enabled: true, source: 'PERSON', offer: 'CHIP' }]);
    expect((await w.issueNote()).status).toBe(201);
    // Off wins over the goods signal the note just gave; null returns to the reading.
    expect((await read(await w.setSwitch(false))).documentTypeSettings[0]).toMatchObject({ enabled: false, source: 'PERSON', offer: 'HIDDEN' });
    expect((await read(await w.issueNote())).error.details.reason).toBe('DOCUMENT_TYPE_OFF');
    expect((await read(await w.setSwitch(null))).documentTypeSettings[0]).toMatchObject({ enabled: true, source: 'INFERRED', offer: 'CHIP' });
    const got = await read(await h.app.request('/v1/issuing/settings', { headers: w.on }));
    expect(got.documentTypeSettings[0].offer).toBe('CHIP');
    expect(got.counters.map((k: { docType: string }) => k.docType)).toContain('DELIVERY_NOTE');
  });

  it('the type suggestion offers a delivery note to a client whose last opening document was one, with its lines', async () => {
    const h = harness();
    const w = await world(h);
    const first = await read(await w.issueNote({ lines: [{ description: 'Awassi ram', kind: 'GOODS', quantity: '12', unit: 'head' }] }));
    const suggestion = await read(await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.customerId}`, { headers: w.on }));
    expect(suggestion).toMatchObject({ docType: 'DELIVERY_NOTE', source: 'LAST_TO_CLIENT' });
    expect(suggestion.prefill).toEqual({ fromDocumentId: first.id, pricesShown: false, lines: [{ description: 'Awassi ram', kind: 'GOODS', quantity: '12', unit: 'head', unitPrice: null }] });
    // A cancelled note is not prefilled from (and the history skips it).
    await w.post(`/v1/issued-documents/${first.id}/cancel`, {});
    const after = await read(await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.customerId}`, { headers: w.on }));
    expect(after.docType).not.toBe('DELIVERY_NOTE');
    expect(after.prefill).toBeNull();
    // A new client is not offered a note because the business issued one.
    const other = await read(await h.app.request('/v1/customers', json({ name: 'Other' }, { ...w.on, ...idem() })));
    await w.issueNote();
    const fresh = await read(await h.app.request(`/v1/issuing/type-suggestion?customerId=${other.id}`, { headers: w.on }));
    expect(fresh.docType).not.toBe('DELIVERY_NOTE');
  });

  it('switched off, a client\'s delivery-note history suggests nothing hidden', async () => {
    const h = harness();
    const w = await world(h);
    await w.issueNote();
    await w.setSwitch(false);
    const suggestion = await read(await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.customerId}`, { headers: w.on }));
    expect(suggestion.docType).not.toBe('DELIVERY_NOTE');
  });
});

describe('DELIVERY_NOTES off (MUT-2143)', () => {
  it('hides the type, the settings and the feature; issuing or switching is FEATURE_OFF', async () => {
    const h = harness({ deliveryNotes: false });
    const w = await world(h);
    expect((await read(await w.issueNote())).error.details).toMatchObject({ reason: 'FEATURE_OFF', field: 'docType' });
    expect((await read(await h.app.request('/v1/issued-documents/preview', json(w.noteBody(), w.on)))).error.details.reason).toBe('FEATURE_OFF');
    const rules = await w.rules();
    expect(rules.documentTypes.map((t: { type: string }) => t.type)).not.toContain('DELIVERY_NOTE');
    expect(rules.dealerTypes[0].issues).not.toContain('DELIVERY_NOTE');
    expect(rules.documentTypeSettings).toBeUndefined();
    const settings = await read(await h.app.request('/v1/issuing/settings', { headers: w.on }));
    expect(settings.documentTypeSettings).toBeUndefined();
    expect(settings.counters.map((k: { docType: string }) => k.docType)).not.toContain('DELIVERY_NOTE');
    expect((await read(await w.setSwitch(true))).error.details.reason).toBe('FEATURE_OFF');
    const suggestion = await read(await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.customerId}`, { headers: w.on }));
    expect(suggestion.prefill).toBeUndefined();
    const me = await read(await h.app.request('/v1/me', { headers: w.owner.auth }));
    expect(me.user.features).not.toContain('delivery_notes');
  });

  it('on, /v1/me names delivery_notes', async () => {
    const h = harness();
    const w = await world(h);
    const me = await read(await h.app.request('/v1/me', { headers: w.owner.auth }));
    expect(me.user.features).toContain('delivery_notes');
  });
});
