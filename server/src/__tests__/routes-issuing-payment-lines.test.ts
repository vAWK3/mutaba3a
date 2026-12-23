import { describe, expect, it } from 'vitest';
import { ADMIN, issuingHarness, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1481 (ADR-534): a receipt or invoice-receipt paid in several lines. `payments[]` XOR `payment`; the lines add up to
 * the gross and VAT stays on the document; each line is one Received with its own method; cash may carry what was
 * tendered (change is printed and returned, never money in); a cash-limit warning never blocks; a bundle of cheques
 * takes one receipt that posts no new Received; PAYMENT_LINES off refuses more than one line.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const CHEQUE = (number: string) => ({ number, bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-12-20' });

async function world(options: { paymentLines?: boolean; cheques?: boolean } = {}) {
  const h = issuingHarness({ cheques: options.cheques ?? true, paymentLines: options.paymentLines ?? true });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const created = await h.app.request('/v1/profiles', json({ name: 'Barmajiyat', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...owner.auth, ...idem() }));
  const profileId = (await read(created)).id as string;
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  const post = (path: string, body: unknown, extra: Record<string, string> = {}) => h.app.request(path, json(body, { ...on, ...idem(), ...extra }));
  const get = async (path: string) => (await read(await h.app.request(path, { headers: on }))) as Loose;
  const customer = async (kind: 'PERSON' | 'BUSINESS' = 'BUSINESS') => (await read(await post('/v1/customers', { name: kind === 'BUSINESS' ? 'Haddad Trading' : 'Rana', kind }))).id as string;
  const lines = (unitPrice: string) => [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice }];
  const doc = (body: Record<string, unknown>) => ({ documentDate: today, currency: 'ILS', language: 'en', ...body });
  const issue = (body: Record<string, unknown>, key = idem()) => h.app.request('/v1/issued-documents', json(doc(body), { ...on, ...key }));
  const reason = async (res: Response) => {
    const body = (await read(res)) as Loose;
    return { status: res.status, reason: body.error?.details?.reason as string | undefined, field: body.error?.details?.field as string | undefined };
  };
  const paymentsOf = async () => [...(await h.store.payments.list(profileId, {}, { limit: 500, cursor: null })).items];
  return { h, on, profileId, today, post, get, customer, lines, issue, reason, paymentsOf };
}

describe('MUT-1481: payments[] on an issued document', () => {
  it('a split cash + card invoice-receipt with change: two Received, the change printed and returned, VAT on the document', async () => {
    const w = await world();
    const customerId = await w.customer();
    // 1000.00 + 18% VAT = 1180.00, paid 700 cash (tendered 750) and 480 by card.
    const res = await w.issue({
      docType: 'TAX_INVOICE_RECEIPT',
      customerId,
      lines: w.lines('1000.00'),
      payments: [
        { method: 'CASH', amount: '700.00', receivedOn: w.today, tendered: '750.00' },
        { method: 'CARD', amount: '480.00', receivedOn: w.today, cardLast4: '1234', cardIssuer: 'Isracard' },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const issued = (await read(res)) as Loose;
    expect(issued).toMatchObject({ gross: '1180.00', vat: '180.00', settlement: 'PAID' });
    expect(issued.paymentLines).toEqual([
      expect.objectContaining({ index: 0, method: 'CASH', amount: '700.00', tendered: '750.00', change: '50.00', cardLast4: null }),
      expect.objectContaining({ index: 1, method: 'CARD', amount: '480.00', tendered: null, change: null, cardLast4: '1234', cardIssuer: 'Isracard' }),
    ]);
    // The mirror older readers keep reading: line 0.
    expect(issued.paymentDetails).toMatchObject({ method: 'CASH' });
    const payments = (await w.paymentsOf()).filter((p) => p.origin === 'ISSUED_DOCUMENT');
    // Change is never money in: only the lines' amounts were received.
    expect(payments.map((p) => [p.method, p.amountMinor]).sort()).toEqual([['CARD', 48_000n], ['CASH', 70_000n]]);
    expect(issued.paymentLines.map((l: Loose) => l.paymentId).sort()).toEqual(payments.map((p) => p.id).sort());
    expect(issued.paymentId).toBe(issued.paymentLines[0].paymentId);
  });

  it('a 3-line invoice-receipt keeps one VAT on the document; the lines only split how it was paid', async () => {
    const w = await world();
    const customerId = await w.customer();
    const res = await w.issue({
      docType: 'TAX_INVOICE_RECEIPT',
      customerId,
      lines: w.lines('100.00'),
      payments: [
        { method: 'CASH', amount: '18.00', receivedOn: w.today },
        { method: 'BANK', amount: '50.00', receivedOn: w.today, reference: 'TRX-9' },
        { method: 'OTHER', amount: '50.00', receivedOn: w.today, reference: 'Bit' },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const issued = (await read(res)) as Loose;
    expect(issued).toMatchObject({ net: '100.00', vat: '18.00', gross: '118.00' });
    expect(issued.paymentLines.map((l: Loose) => [l.method, l.amount, l.reference])).toEqual([['CASH', '18.00', null], ['BANK', '50.00', 'TRX-9'], ['OTHER', '50.00', 'Bit']]);
  });

  it('a 6-cheque receipt: six lines, six Received, six cheques', async () => {
    const w = await world();
    const customerId = await w.customer();
    const payments = Array.from({ length: 6 }, (_, i) => ({ method: 'CHEQUE', amount: '100.00', receivedOn: w.today, cheque: CHEQUE(String(1001 + i)) }));
    const res = await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('600.00'), payments });
    expect(res.status, await res.clone().text()).toBe(201);
    const issued = (await read(res)) as Loose;
    expect(issued.paymentLines).toHaveLength(6);
    expect(issued.paymentLines.map((l: Loose) => l.cheque.number)).toEqual(['1001', '1002', '1003', '1004', '1005', '1006']);
    expect(issued.paymentLines.every((l: Loose) => l.chequeId && l.paymentId)).toBe(true);
    expect((await w.get('/v1/cheques')).items).toHaveLength(6);
  });

  it('refusals: the sum, both shapes, a cheque line without its cheque, OTHER without a reference, tendered below the amount, card fields off a card', async () => {
    const w = await world();
    const customerId = await w.customer();
    const receipt = (payments: unknown[], extra: Record<string, unknown> = {}) => w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('100.00'), payments, ...extra });
    const cash = (amount: string, more: Record<string, unknown> = {}) => ({ method: 'CASH', amount, receivedOn: w.today, ...more });
    expect(await w.reason(await receipt([cash('60.00'), cash('30.00')]))).toMatchObject({ status: 422, reason: 'PAYMENT_LINES_TOTAL', field: 'payments' });
    expect(await w.reason(await receipt([cash('100.00')], { payment: { method: 'CASH', receivedOn: w.today } }))).toMatchObject({ status: 422, reason: 'PAYMENT_OR_PAYMENTS' });
    expect(await w.reason(await receipt([cash('50.00'), { method: 'CHEQUE', amount: '50.00', receivedOn: w.today }]))).toMatchObject({ status: 422, reason: 'CHEQUE_DETAILS_REQUIRED', field: 'payments[1].cheque' });
    expect(await w.reason(await receipt([cash('50.00'), { method: 'OTHER', amount: '50.00', receivedOn: w.today }]))).toMatchObject({ status: 422, reason: 'REFERENCE_REQUIRED', field: 'payments[1].reference' });
    expect(await w.reason(await receipt([cash('100.00', { tendered: '90.00' })]))).toMatchObject({ status: 422, reason: 'TENDERED_BELOW_AMOUNT', field: 'payments[0].tendered' });
    expect(await w.reason(await receipt([cash('100.00', { cardLast4: '1234' })]))).toMatchObject({ status: 422, reason: 'FIELD_NOT_ALLOWED_FOR_METHOD', field: 'payments[0].cardLast4' });
    expect(await w.reason(await receipt([{ method: 'CARD', amount: '100.00', receivedOn: w.today, tendered: '100.00' }]))).toMatchObject({ status: 422, reason: 'FIELD_NOT_ALLOWED_FOR_METHOD', field: 'payments[0].tendered' });
    // Never a full card number: the schema takes 4 digits only.
    expect((await receipt([{ method: 'CARD', amount: '100.00', receivedOn: w.today, cardLast4: '4580123412341234' }])).status).toBe(422);
    // Nothing was issued or received on any refusal.
    expect(await w.paymentsOf()).toEqual([]);
  });

  it('a retry with the same key returns the same document and the same Received', async () => {
    const w = await world();
    const customerId = await w.customer();
    const key = idem();
    const body = { docType: 'RECEIPT', customerId, lines: w.lines('100.00'), payments: [{ method: 'CASH', amount: '40.00', receivedOn: w.today }, { method: 'BANK', amount: '60.00', receivedOn: w.today }] };
    const first = (await read(await w.issue(body, key))) as Loose;
    const again = await w.issue(body, key);
    expect(again.status).toBeLessThan(300);
    const second = (await read(again)) as Loose;
    expect(second.id).toBe(first.id);
    expect(second.paymentLines.map((l: Loose) => l.paymentId)).toEqual(first.paymentLines.map((l: Loose) => l.paymentId));
    expect(await w.paymentsOf()).toHaveLength(2);
  });

  it('PAYMENT_LINES off: one line still works, more is PAYMENT_LINES_OFF, and /v1/me never names it', async () => {
    const w = await world({ paymentLines: false });
    const customerId = await w.customer();
    const one = await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('100.00'), payments: [{ method: 'CASH', amount: '100.00', receivedOn: w.today, tendered: '200.00' }] });
    expect(one.status, await one.clone().text()).toBe(201);
    expect(((await read(one)) as Loose).paymentLines[0]).toMatchObject({ change: '100.00' });
    const two = await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('100.00'), payments: [{ method: 'CASH', amount: '50.00', receivedOn: w.today }, { method: 'CASH', amount: '50.00', receivedOn: w.today }] });
    expect(await w.reason(two)).toMatchObject({ status: 422, reason: 'PAYMENT_LINES_OFF' });
    expect((await w.get('/v1/me')).user.features).not.toContain('payment_lines');
    const on = await world();
    expect((await on.get('/v1/me')).user.features).toContain('payment_lines');
  });

  it('the single `payment` is unchanged: one line for the gross, read back as paymentLines', async () => {
    const w = await world({ paymentLines: false });
    const res = await w.issue({ docType: 'RECEIPT', skipCustomer: true, lines: w.lines('250.00'), payment: { method: 'BANK', receivedOn: w.today, reference: 'R-1' } });
    expect(res.status, await res.clone().text()).toBe(201);
    const issued = (await read(res)) as Loose;
    expect(issued.paymentDetails).toEqual({ method: 'BANK', reference: 'R-1', receivedOn: w.today });
    expect(issued.paymentLines).toEqual([expect.objectContaining({ index: 0, method: 'BANK', amount: '250.00', reference: 'R-1', paymentId: issued.paymentId })]);
  });
});

describe('MUT-1481 (L5): the cash-limit warning never blocks', () => {
  it('above the limit the check and the issue both warn and the issue goes through; at or below it, nothing', async () => {
    const w = await world();
    const customerId = await w.customer('PERSON');
    const body = (amount: string) => ({ docType: 'RECEIPT', customerId, lines: w.lines(amount), payments: [{ method: 'CASH', amount, receivedOn: w.today }] });
    const check = (await read(await w.post('/v1/issued-documents/preview', { ...body('6500.00'), documentDate: w.today, currency: 'ILS', language: 'en' }))) as Loose;
    expect(check.warnings).toEqual([{ code: 'CASH_OVER_LIMIT', limit: '6000.00', currency: 'ILS' }]);
    const over = await w.issue(body('6500.00'));
    expect(over.status).toBe(201);
    expect(((await read(over)) as Loose).warnings).toEqual([{ code: 'CASH_OVER_LIMIT', limit: '6000.00', currency: 'ILS' }]);
    const under = await w.issue(body('6000.00'));
    expect(under.status).toBe(201);
    expect(((await read(under)) as Loose).warnings).toBeUndefined();
    const quiet = (await read(await w.post('/v1/issued-documents/preview', { ...body('100.00'), documentDate: w.today, currency: 'ILS', language: 'en' }))) as Loose;
    expect(quiet.warnings).toEqual([]);
  });

  it('only the cash lines count, and a walk-in (no customer) counts as a private person', async () => {
    const w = await world();
    const walkIn = await w.issue({ docType: 'RECEIPT', skipCustomer: true, lines: w.lines('7000.00'), payments: [{ method: 'CASH', amount: '6500.00', receivedOn: w.today }, { method: 'CARD', amount: '500.00', receivedOn: w.today }] });
    expect(((await read(walkIn)) as Loose).warnings?.[0]?.code).toBe('CASH_OVER_LIMIT');
    const card = await w.issue({ docType: 'RECEIPT', skipCustomer: true, lines: w.lines('7000.00'), payments: [{ method: 'CASH', amount: '1000.00', receivedOn: w.today }, { method: 'CARD', amount: '6000.00', receivedOn: w.today }] });
    expect(((await read(card)) as Loose).warnings).toBeUndefined();
  });
});

describe('MUT-1481 (C3): a receipt for a bundle of cheques', () => {
  async function bundle(w: Awaited<ReturnType<typeof world>>, customerId: string) {
    const res = await w.post('/v1/cheque-bundles', { customerId, currency: 'ILS', cheques: ['100.00', '200.00', '300.00'].map((amount, i) => ({ ...CHEQUE(String(501 + i)), amount })) });
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as Loose;
  }

  it('one line per cheque from the cheque rows; it takes the Received over and posts none', async () => {
    const w = await world();
    const customerId = await w.customer();
    const recorded = await bundle(w, customerId);
    const before = await w.paymentsOf();
    const res = await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('600.00'), fromEntry: { kind: 'bundle', bundleId: recorded.bundleId } });
    expect(res.status, await res.clone().text()).toBe(201);
    const issued = (await read(res)) as Loose;
    expect(issued.paymentLines.map((l: Loose) => [l.method, l.amount, l.cheque.number])).toEqual([['CHEQUE', '100.00', '501'], ['CHEQUE', '200.00', '502'], ['CHEQUE', '300.00', '503']]);
    expect(issued.paymentLines.map((l: Loose) => l.paymentId)).toEqual(recorded.payments.map((p: Loose) => p.id));
    const after = await w.paymentsOf();
    expect(after).toHaveLength(before.length);
    expect(after.every((p) => p.origin === 'ISSUED_DOCUMENT')).toBe(true);
    // Each of its Received stands on the receipt (the HAS_DOCUMENT guard reads this), not only the first.
    for (const p of recorded.payments) expect(await w.h.store.issuing.moneyDocumentOn(w.profileId, p.id)).toMatchObject({ id: issued.id, docType: 'RECEIPT' });
    // The bundle takes one receipt only.
    expect((await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('600.00'), fromEntry: { kind: 'bundle', bundleId: recorded.bundleId } })).status).toBe(404);
  });

  it('the gross must be the bundle\'s total; a receipt only; CHEQUES or PAYMENT_LINES off is FEATURE_OFF', async () => {
    const w = await world();
    const customerId = await w.customer();
    const recorded = await bundle(w, customerId);
    const from = { kind: 'bundle', bundleId: recorded.bundleId };
    expect(await w.reason(await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('500.00'), fromEntry: from }))).toMatchObject({ status: 422, reason: 'ENTRY_MISMATCH' });
    expect(await w.reason(await w.issue({ docType: 'TAX_INVOICE_RECEIPT', customerId, lines: w.lines('600.00'), fromEntry: from }))).toMatchObject({ status: 422, reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    expect((await w.issue({ docType: 'RECEIPT', customerId, lines: w.lines('600.00'), fromEntry: { kind: 'bundle', bundleId: '00000000-0000-4000-8000-000000000999' } })).status).toBe(404);
    const off = await world({ paymentLines: false });
    const offCustomer = await off.customer();
    const offBundle = await bundle(off, offCustomer);
    expect(await off.reason(await off.issue({ docType: 'RECEIPT', customerId: offCustomer, lines: off.lines('600.00'), fromEntry: { kind: 'bundle', bundleId: offBundle.bundleId } }))).toMatchObject({ status: 422, reason: 'FEATURE_OFF' });
  });
});

describe('MUT-1481 AC11 (with MUT-1641): a tax invoice paid by a 3-line receipt', () => {
  it('reads Paid; a bounced cheque line reopens it and the receipt stays as issued', async () => {
    const w = await world();
    const customerId = await w.customer();
    const invoice = (await read(await w.issue({ docType: 'TAX_INVOICE', customerId, lines: w.lines('100.00') }))) as Loose;
    expect(invoice.gross).toBe('118.00');
    const receiptRes = await w.issue({
      docType: 'RECEIPT',
      customerId,
      appliesToDocumentId: invoice.id,
      lines: w.lines('118.00'),
      payments: [
        { method: 'CASH', amount: '18.00', receivedOn: w.today },
        { method: 'CARD', amount: '50.00', receivedOn: w.today, cardLast4: '9876' },
        { method: 'CHEQUE', amount: '50.00', receivedOn: w.today, cheque: CHEQUE('777') },
      ],
    });
    expect(receiptRes.status, await receiptRes.clone().text()).toBe(201);
    const receipt = (await read(receiptRes)) as Loose;
    expect((await w.get(`/v1/issued-documents/${invoice.id}`)).settlement).toBe('PAID');
    const [cheque] = (await w.get('/v1/cheques')).items;
    const bounced = await w.h.app.request(`/v1/cheques/${cheque.id}/bounce`, { method: 'POST', headers: { ...w.on, 'if-match': String(cheque.version) } });
    expect(bounced.status, await bounced.clone().text()).toBe(200);
    const reopened = await w.get(`/v1/issued-documents/${invoice.id}`);
    expect(reopened).toMatchObject({ settlement: 'PARTLY_PAID', outstanding: '50.00' });
    const still = await w.get(`/v1/issued-documents/${receipt.id}`);
    expect(still.paymentLines).toHaveLength(3);
    expect(still.gross).toBe('118.00');
  });
});
