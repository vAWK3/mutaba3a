import { describe, expect, it } from 'vitest';
import { ABANDONED_AFTER_MS } from '../idempotency.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type Loose } from './helpers/accountants.js';

/** MUT-2829: a document is issued once, also when the server fails after writing it and the answer never arrives. */
async function world() {
  const h = accountantHarness({ quotes: true });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  const must = async (res: Response | Promise<Response>, status: number): Promise<Loose> => {
    const r = await res;
    expect(r.status, await r.clone().text()).toBe(status);
    return read(r);
  };
  const nour = await must(h.app.request('/v1/customers', json({ name: 'Nour Design' }, { ...on, ...idem() })), 201);
  const body = (docType: string, more: Record<string, unknown> = {}) => ({
    docType, documentDate: '2026-11-06', currency: 'ILS', language: 'en', pricesIncludeVat: true, customerId: nour.id,
    lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', pricesIncludeVat: true }],
    ...(docType === 'RECEIPT' ? { payment: { method: 'BANK', receivedOn: '2026-11-06' } } : {}), ...more,
  });
  const send = (path: string, sent: unknown, key = idem()) => h.app.request(path, json(sent, { ...on, ...key }));
  const issue = (sent: unknown, key = idem()) => send('/v1/issued-documents', sent, key);
  const outcome = (key: { 'idempotency-key': string }, headers = on) => h.app.request(`/v1/issuing/requests/${key['idempotency-key']}`, { headers });
  const issued = async (docType: string) => (await must(h.app.request(`/v1/issued-documents?docType=${docType}`, { headers: on }), 200)).items as Loose[];
  /** The write lands, and recording it in the history fails right after: the person gets a 500. */
  const failOnce = (action: string) => {
    const append = h.store.audit.append;
    h.store.audit.append = async (event) => {
      if (event.action !== action) return append(event);
      h.store.audit.append = append;
      throw new Error('the database went away');
    };
  };
  return { h, on, owner, profileId, must, body, send, issue, outcome, issued, failOnce };
}

describe('an issue whose answer was lost (MUT-2829)', () => {
  it('sent again, it answers with the document it issued, not with what that document now refuses', async () => {
    const w = await world();
    const quote = await w.must(w.issue(w.body('QUOTE')), 201);
    const sent = w.body('TAX_INVOICE', { fromQuote: { id: quote.id, share: { mode: 'FULL' } } });
    const key = idem();
    w.failOnce('issued_document.issued');
    await w.must(w.issue(sent, key), 500);
    const again = await w.must(w.issue(sent, key), 201);
    expect((await w.issued('TAX_INVOICE')).map((d) => d.id)).toEqual([again.id]);
    // Under another key it is a new request, and the quote has nothing left.
    expect((await w.must(w.issue(sent), 409)).error.details.reason).toBe('QUOTE_FULLY_CONVERTED');
  });

  it('asked by its key: the document, or nothing issued', async () => {
    const w = await world();
    const [lost, refused, never] = [idem(), idem(), idem()];
    w.failOnce('issued_document.issued');
    await w.must(w.issue(w.body('TAX_INVOICE'), lost), 500);
    const [invoice] = await w.issued('TAX_INVOICE');
    expect(await w.must(w.outcome(lost), 200)).toMatchObject({ status: 'ISSUED', document: { id: invoice.id, number: invoice.number, docType: 'TAX_INVOICE' } });
    await w.must(w.issue(w.body('TAX_INVOICE', { documentDate: '2026-10-01' }), refused), 422);
    for (const key of [refused, never]) expect(await w.must(w.outcome(key), 200)).toEqual({ status: 'NONE' });
    const stranger = await person(w.h);
    await w.h.app.request(`/admin/v1/users/${stranger.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
    const other = stranger.on(await businessOf(w.h, stranger, 'Another'));
    expect(await w.must(w.outcome(lost, other), 200)).toEqual({ status: 'NONE' });
  });

  it('a request that died without an answer is running for a while, then free to go again', async () => {
    const w = await world();
    const key = idem();
    const claim = w.h.store.idempotency.complete;
    w.h.store.idempotency.complete = async () => undefined;
    await w.must(w.issue(w.body('TAX_INVOICE', { documentDate: '2026-10-01' }), key), 201);
    w.h.store.idempotency.complete = claim;
    const [first] = await w.issued('TAX_INVOICE');
    await w.must(w.issue(w.body('TAX_INVOICE', { documentDate: '2026-10-01' }), key), 409);
    w.h.setNow(new Date(w.h.now().getTime() + ABANDONED_AFTER_MS + 1));
    expect((await w.must(w.issue(w.body('TAX_INVOICE', { documentDate: '2026-10-01' }), key), 201)).id).toBe(first.id);
    expect(await w.issued('TAX_INVOICE')).toHaveLength(1);
  });

  it('with no document, it is RUNNING until it can no longer be', async () => {
    const w = await world();
    const key = idem();
    const store = w.h.store;
    const { complete } = store.idempotency;
    store.idempotency.complete = async () => undefined;
    await w.must(w.issue(w.body('TAX_INVOICE', { customerId: '00000000-0000-4000-8000-0000000000aa' }), key), 404);
    store.idempotency.complete = complete;
    expect((await w.must(w.outcome(key), 200)).status).toBe('RUNNING');
    w.h.setNow(new Date(w.h.now().getTime() + ABANDONED_AFTER_MS + 1));
    expect((await w.must(w.outcome(key), 200)).status).toBe('NONE');
  });

  it('"Same payment" whose request died after putting it there is taken over, and moves no money twice', async () => {
    const w = await world();
    const invoice = await w.must(w.issue(w.body('TAX_INVOICE')), 201);
    await w.must(w.issue(w.body('RECEIPT')), 201);
    const asked = () => w.must(w.h.app.request(`/v1/issuing/recorded-money?documentId=${invoice.id}&amount=500.00`, { headers: w.on }), 200);
    const [payment] = (await asked()).payments;
    const key = idem();
    const put = () => w.send(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: payment.id, version: payment.version }, key);
    const store = w.h.store;
    const { complete } = store.idempotency;
    store.idempotency.complete = async () => undefined;
    await w.must(put(), 200);
    store.idempotency.complete = complete;
    await w.must(put(), 409);
    w.h.setNow(new Date(w.h.now().getTime() + ABANDONED_AFTER_MS + 1));
    expect((await w.must(put(), 200)).id).toBe(invoice.id);
    expect((await asked()).onInvoice).toMatchObject([{ paymentId: payment.id, amount: '500.00' }]);
  });

  it('"Same payment" sent again after a lost answer finds its own payment on the invoice', async () => {
    const w = await world();
    const invoice = await w.must(w.issue(w.body('TAX_INVOICE')), 201);
    await w.must(w.issue(w.body('RECEIPT')), 201);
    const [payment] = (await w.must(w.h.app.request(`/v1/issuing/recorded-money?documentId=${invoice.id}&amount=500.00`, { headers: w.on }), 200)).payments;
    const put = () => w.send(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: payment.id, version: payment.version }, key);
    const key = idem();
    w.failOnce('payment.applied');
    await w.must(put(), 500);
    expect((await w.must(put(), 200)).id).toBe(invoice.id);
    const { onInvoice } = await w.must(w.h.app.request(`/v1/issuing/recorded-money?documentId=${invoice.id}`, { headers: w.on }), 200);
    expect(onInvoice).toMatchObject([{ paymentId: payment.id, amount: '500.00' }]);
  });
});
