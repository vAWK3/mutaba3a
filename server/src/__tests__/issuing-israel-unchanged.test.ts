import { describe, expect, it } from 'vitest';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-2743: what must not move for an Israeli business, with CORE_INVOICING off (production) and on, whether or not it
 * confirmed its billing details. The cases with the switch off pass on the commit before MUT-2743: issuing, whole and partial credit notes, two rates on one document, allocation numbers.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const ISRAEL = { country: 'IL', legalName: 'Barmajiyat Ltd.', line1: 'Main St 1', city: 'Nazareth' };
const line = (unitPrice: string, over: Record<string, unknown> = {}) => ({ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice, ...over });

async function world(confirmed: boolean, coreInvoicing: boolean) {
  const h = issuingHarness({ invoicingJurisdictions: coreInvoicing ? ['IL', 'CORE'] : ['IL'] });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const id = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(id);
  const confirm = () => h.app.request(`/v1/profiles/${id}/billing-details`, json(ISRAEL, owner.auth, 'PUT'));
  if (confirmed) expect((await confirm()).status).toBe(200);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Levant Design Ltd.', taxId: '516123452' }, { ...on, ...idem() })));
  const issue = async (over: Record<string, unknown>) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, ...over }, { ...on, ...idem() }));
    return { status: res.status, body: await read(res) };
  };
  const credit = (originalId: string, lines: unknown[]) => issue({ docType: 'CREDIT_NOTE', originalId, lines });
  const setup = async () => read(await h.app.request('/v1/issuing/setup', { headers: on }));
  return { h, id, on, confirm, issue, credit, setup };
}

describe.each([
  ['confirmed', 'off', true, false],
  ['not confirmed', 'off', false, false],
  ['confirmed', 'on', true, true],
  ['not confirmed', 'on', false, true],
] as const)('an Israeli business, billing details %s, CORE_INVOICING %s', (_details, _switch, confirmed, coreInvoicing) => {
  it('issues, and credits the whole document', async () => {
    const w = await world(confirmed, coreInvoicing);
    expect(await w.setup()).toMatchObject({ canIssue: true, missing: [], steps: { details: 'done' } });
    const invoice = await w.issue({ lines: [line('1000.00')] });
    expect(invoice).toMatchObject({ status: 201, body: { number: 1, net: '1000.00', vat: '180.00', gross: '1180.00', jurisdiction: 'IL', vatRateBasisPoints: 1800 } });
    expect(await w.credit(invoice.body.id, [line('1000.00')])).toMatchObject({ status: 201, body: { number: 1, gross: '1180.00' } });
    expect(await w.credit(invoice.body.id, [line('1.00')])).toMatchObject({ status: 422, body: { error: { details: { reason: 'CREDIT_EXCEEDS_ORIGINAL', maximum: '0' } } } });
  });

  it('a document with VAT and exempt lines is credited in part up to its total, on any line, with no cap per rate', async () => {
    const w = await world(confirmed, coreInvoicing);
    // 1,180.00 at 18% and 500.00 exempt.
    const invoice = await w.issue({ lines: [line('1000.00'), line('500.00', { vatExempt: true })] });
    expect(invoice).toMatchObject({ status: 201, body: { vat: '180.00', gross: '1680.00' } });
    const partly = await w.credit(invoice.body.id, [line('1100.00')]);
    expect(partly).toMatchObject({ status: 201, body: { vat: '198.00', gross: '1298.00' } });
    const over = await w.credit(invoice.body.id, [line('400.00', { vatExempt: true })]);
    expect(over.status).toBe(422);
    expect(over.body.error.details).toEqual({ field: 'lines', reason: 'CREDIT_EXCEEDS_ORIGINAL', maximum: '38200' });
    expect((await w.credit(invoice.body.id, [line('382.00', { vatExempt: true })])).status).toBe(201);
  });

  it('asks for an allocation number from 5,000 before VAT, and takes the one entered', async () => {
    const w = await world(confirmed, coreInvoicing);
    expect(await w.issue({ lines: [line('6000.00')] })).toMatchObject({ status: 409, body: { error: { details: { reason: 'ALLOCATION_NUMBER_REQUIRED', next: 1 } } } });
    expect(await w.issue({ lines: [line('6000.00')], manualAllocation: { number: '123456789', forNumber: 1 } })).toMatchObject({ status: 201, body: { number: 1, allocationNumber: '123456789', allocationSource: 'MANUAL' } });
    expect(await w.issue({ lines: [line('4999.99')] })).toMatchObject({ status: 201, body: { number: 2, allocationNumber: null } });
  });

  it('confirms Israel after its first document, and goes on issuing', async () => {
    const w = await world(confirmed, coreInvoicing);
    expect((await w.issue({ lines: [line('100.00')] })).status).toBe(201);
    if (!confirmed) expect((await w.confirm()).status).toBe(200);
    expect(await w.setup()).toMatchObject({ canIssue: true, missing: [] });
    expect(await w.issue({ lines: [line('100.00')] })).toMatchObject({ status: 201, body: { number: 2 } });
  });
});
