import { describe, expect, it } from 'vitest';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { json, read, type Person } from './helpers/oauth-agent.js';
import { setUpFromMalafat } from './helpers/malafat-issuing.js';

/**
 * MUT-668 (ADR-270 d5, link only): money the API or a connected app recorded (origin INTEGRATION) is issued a receipt or
 * an invoice-receipt from its entry. The document is linked, the payment keeps its origin, and the app that owns it can
 * no longer reverse or correct it (409 HAS_DOCUMENT, MUT-709). A person-owned profile cannot hold an API key, so the
 * world is a Malafat firm (MALAFAT_FIRM_ISSUING on): a member issues, the firm's key records.
 */
let n = 0;
const idem = () => ({ 'idempotency-key': `k668-${++n}-${Math.random().toString(36).slice(2, 10)}` });

async function world() {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  await setUpFromMalafat(h, firm, partner);
  const auth = { authorization: `Bearer ${firm.orgKey}` };
  const on = { ...(partner as Person).cookie, 'x-mutaba3a-profile': firm.organizationId };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...auth, ...idem() })));
  return { h, profileId: firm.organizationId, on, auth, customerId: customer.id as string };
}
type World = Awaited<ReturnType<typeof world>>;
type H = World['h'];

async function recordViaApi(h: H, w: World, amount = '500.00') {
  const preview = await read(await h.app.request('/v1/allocations/preview', json({ customerId: w.customerId, currency: 'ILS', amount, allocations: [] }, w.auth)));
  const res = await h.app.request('/v1/payments', json({ customerId: w.customerId, currency: 'ILS', amount, receivedOn: h.now().toISOString().slice(0, 10), method: 'BANK', reference: 'TR-1', allocations: [], previewToken: preview.previewToken }, { ...w.auth, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)) as { id: string };
}

const issueFor = (h: H, w: World, paymentId: string, docType: string) =>
  h.app.request(
    '/v1/issued-documents',
    json({ docType, documentDate: h.now().toISOString().slice(0, 10), currency: 'ILS', language: 'ar', customerId: w.customerId, fromEntry: { kind: 'received', id: paymentId }, lines: [{ description: 'دفعة', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', pricesIncludeVat: true }] }, { ...w.on, ...idem() }),
  );
const dueItems = async (h: H, w: World) =>
  ((await read(await h.app.request('/v1/documents-due', { headers: w.on }))).groups as Array<{ items: Array<{ entry: { id: string }; issuable: boolean; kind: string; reason: string | null }> }>).flatMap((g) => g.items);

describe('MUT-668: an API-recorded payment issues a document, link only', () => {
  it('is listed in documents due as issuable, and an invoice-receipt issues from it; the payment keeps its origin', async () => {
    const w = await world();
    const h = w.h;
    const payment = await recordViaApi(h, w);
    expect(await dueItems(h, w)).toMatchObject([{ entry: { id: payment.id }, kind: 'TAX_INVOICE_RECEIPT', issuable: true }]);

    const res = await issueFor(h, w, payment.id, 'TAX_INVOICE_RECEIPT');
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', paymentId: payment.id });
    expect(await h.store.payments.getById(w.profileId, payment.id)).toMatchObject({ origin: 'INTEGRATION', status: 'POSTED', amountMinor: 50_000n });
    // The read model the app reads says it is documented, and it is no longer due.
    expect(await read(await h.app.request(`/v1/payments/${payment.id}`, { headers: w.auth }))).toMatchObject({ hasDocument: true });
    expect(await dueItems(h, w)).toEqual([]);
  });

  it('a receipt issues from it too', async () => {
    const w = await world();
    const h = w.h;
    const payment = await recordViaApi(h, w);
    const res = await issueFor(h, w, payment.id, 'RECEIPT');
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await h.store.payments.getById(w.profileId, payment.id)).toMatchObject({ origin: 'INTEGRATION' });
  });

  it('MUT-2828: its receipt on an owed tax invoice pays that invoice; the payment stays one and keeps its origin', async () => {
    const w = await world();
    const h = w.h;
    const project = await read(await h.app.request('/v1/projects', json({ customerId: w.customerId, name: 'Case', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `p-${++n}` } }, { ...w.auth, ...idem() })));
    const line = [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', pricesIncludeVat: true }];
    const base = { documentDate: h.now().toISOString().slice(0, 10), currency: 'ILS', language: 'en', customerId: w.customerId, lines: line };
    const issued = await h.app.request('/v1/issued-documents', json({ ...base, docType: 'TAX_INVOICE', projectId: project.id }, { ...w.on, ...idem() }));
    expect(issued.status, await issued.clone().text()).toBe(201);
    const invoice = await read(issued);
    const payment = await recordViaApi(h, w);
    expect(await dueItems(h, w)).toMatchObject([{ entry: { id: payment.id }, kind: 'RECEIPT', issuable: true, appliesToDocumentId: invoice.id }]);

    const all = await h.app.request('/v1/issued-documents', json({ ...base, docType: 'RECEIPT', fromEntry: { kind: 'received', id: payment.id }, appliesToDocumentId: invoice.id }, { ...w.on, ...idem() }));
    expect(all.status, await all.clone().text()).toBe(201);
    expect(await h.store.payments.getById(w.profileId, payment.id)).toMatchObject({ origin: 'INTEGRATION', allocatedMinor: 50_000n });
    expect(await h.store.receivables.getById(w.profileId, invoice.receivableId)).toMatchObject({ status: 'SETTLED', paidMinor: 50_000n });
    expect(await dueItems(h, w)).toEqual([]);
  });

  it('once a document exists the owning app can no longer reverse or correct it (409 HAS_DOCUMENT)', async () => {
    const w = await world();
    const h = w.h;
    const payment = await recordViaApi(h, w);
    expect((await issueFor(h, w, payment.id, 'RECEIPT')).status).toBe(201);

    const reverse = await h.app.request(`/v1/payments/${payment.id}/reverse`, json({ reason: 'Wrong amount' }, { ...w.auth, ...idem() }));
    expect(reverse.status).toBe(409);
    expect((await read(reverse)).error.details.reason).toBe('HAS_DOCUMENT');

    const preview = await h.app.request(`/v1/payments/${payment.id}/correct/preview`, json({ amount: '400.00', method: 'BANK', receivedOn: h.now().toISOString().slice(0, 10), allocations: [] }, w.auth));
    expect(preview.status, await preview.clone().text()).toBe(409);
    expect((await read(preview)).error.details.reason).toBe('HAS_DOCUMENT');
    const correct = await h.app.request(`/v1/payments/${payment.id}/correct`, json({ amount: '400.00', method: 'BANK', receivedOn: h.now().toISOString().slice(0, 10), previewToken: 'a'.repeat(64), reasonCode: 'ENTERED_BY_MISTAKE', allocations: [] }, { ...w.auth, ...idem() }));
    expect(correct.status, await correct.clone().text()).toBe(409);
    expect((await read(correct)).error.details.reason).toBe('HAS_DOCUMENT');
    expect(await h.store.payments.getById(w.profileId, payment.id)).toMatchObject({ status: 'POSTED' });
  });

  it('a second document for the same payment is refused', async () => {
    const w = await world();
    const h = w.h;
    const payment = await recordViaApi(h, w);
    expect((await issueFor(h, w, payment.id, 'RECEIPT')).status).toBe(201);
    expect((await issueFor(h, w, payment.id, 'TAX_INVOICE_RECEIPT')).status).toBeGreaterThanOrEqual(400);
  });
});
