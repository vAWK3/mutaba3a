import { describe, expect, it } from 'vitest';
import { ADMIN, issuingHarness, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1443 AC 6 (ADR-493, §5(ב)): a receipt for a cheque prints its number, bank, branch, account and date. With the
 * cheque on the payment line CHEQUE is issuable (and the payment it posts records the cheque); issuing from a Received
 * paid by cheque takes the cheque recorded with it; without one it stays CHEQUE_DETAILS_REQUIRED.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const CHEQUE = { number: '123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-12-20' };

async function world(cheques = true) {
  const h = issuingHarness({ cheques });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const created = await h.app.request('/v1/profiles', json({ name: 'Barmajiyat', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...owner.auth, ...idem() }));
  const profileId = (await read(created)).id as string;
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  const receipt = (payment: Record<string, unknown>) => ({ docType: 'RECEIPT', skipCustomer: true, documentDate: today, currency: 'ILS', language: 'en', payment: { receivedOn: today, ...payment }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] });
  const issue = (b: Record<string, unknown>) => h.app.request('/v1/issued-documents', json(b, { ...on, ...idem() }));
  const reason = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason as string | undefined });
  return { h, on, today, receipt, issue, reason };
}

describe('MUT-1443: a receipt for a cheque', () => {
  it('without the cheque it is still CHEQUE_DETAILS_REQUIRED; with it the document carries it and its payment records it', async () => {
    const w = await world();
    expect(await w.reason(await w.issue(w.receipt({ method: 'CHEQUE' })))).toEqual({ status: 422, reason: 'CHEQUE_DETAILS_REQUIRED' });
    const res = await w.issue(w.receipt({ method: 'CHEQUE', cheque: CHEQUE }));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = (await read(res)) as Loose;
    expect(doc.paymentDetails).toMatchObject({ method: 'CHEQUE', cheque: CHEQUE });
    const page = (await read(await w.h.app.request('/v1/cheques', { headers: w.on }))) as Loose;
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ number: '123', account: '987654321', amount: '500.00', state: 'IN_HAND' });
  });

  it('a cheque on another method, or a wrong field, is refused by its reason', async () => {
    const w = await world();
    expect(await w.reason(await w.issue(w.receipt({ method: 'CASH', cheque: CHEQUE })))).toEqual({ status: 422, reason: 'CHEQUE_METHOD_MISMATCH' });
    expect(await w.reason(await w.issue(w.receipt({ method: 'CHEQUE', cheque: { ...CHEQUE, branch: 'x' } })))).toEqual({ status: 422, reason: 'BRANCH_INVALID' });
  });

  it('issuing from a Received paid by cheque takes the cheque recorded with it', async () => {
    const w = await world();
    const received = (await read(await w.h.app.request('/v1/income', json({ kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: w.today, method: 'CHEQUE', cheque: CHEQUE }, { ...w.on, ...idem() })))) as Loose;
    const res = await w.issue({ docType: 'RECEIPT', skipCustomer: true, documentDate: w.today, currency: 'ILS', language: 'en', fromEntry: { kind: 'received', id: received.id }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    expect(((await read(res)) as Loose).paymentDetails).toMatchObject({ method: 'CHEQUE', cheque: CHEQUE });
  });

  it('CHEQUES off: a cheque on the payment line is FEATURE_OFF', async () => {
    const w = await world(false);
    expect(await w.reason(await w.issue(w.receipt({ method: 'CHEQUE', cheque: CHEQUE })))).toEqual({ status: 422, reason: 'FEATURE_OFF' });
  });
});
