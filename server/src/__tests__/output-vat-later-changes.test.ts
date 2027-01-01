import { afterAll, describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type Loose } from './helpers/accountants.js';

/** MUT-2837: money put on a charge, or a charge credited, after its receipt counted. Prices include 18% VAT: 590.00 holds 90.00. Today is 2026-11-06.
 * The charges carry VAT and no VAT choice of a person's, and the money is a connected app's: issuing takes over neither. */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const prisma = url ? PrismaLedgerStore.connect(url) : null;
afterAll(async () => void (await prisma?.disconnect()));
const STORES: Array<[string, () => LedgerStore]> = [['memory', () => new MemoryLedgerStore()], ...(prisma ? [['Prisma', () => prisma] as [string, () => LedgerStore]] : [])];

async function world(store: LedgerStore) {
  const h = issuingHarness({ store, documentFlow: true });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  const must = async (path: string, body: unknown, status: number): Promise<Loose> => {
    const res = await h.app.request(path, json(body, { ...on, ...idem() }));
    expect(res.status, `${path} ${await res.clone().text()}`).toBe(status);
    return read(res);
  };
  const customer = await must('/v1/customers', { name: 'Acme Digital Ltd.' }, 201);
  const at = new Date('2026-11-06T09:00:00.000Z');
  const minor = (amount: string) => BigInt(amount.replace('.', ''));
  const base = { organizationId: profileId, customerId: customer.id as string, projectId: null, currency: 'ILS', createdByUserId: owner.userId, requestId: null };
  const owed = (amount: string, postingDate: string) => {
    const grossMinor = minor(amount);
    const netMinor = (grossMinor * 100n) / 118n;
    return store.receivables.createAdjustment({ ...base, netMinor, vatMinor: grossMinor - netMinor, grossMinor, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, title: null, dueDate: '2026-12-31', postingDate, postedAt: at }, at);
  };
  const received = async (amount: string, receivedOn: string) =>
    (await store.payments.create({ ...base, amountMinor: minor(amount), receivedOn, method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, at)).payment;
  const captured = (amount: string, occurredOn: string) => must('/v1/income', { kind: 'received', amount, currency: 'ILS', occurredOn, customerId: customer.id }, 201);
  const issue = (docType: string, documentDate: string, amount: string, over: Record<string, unknown>) =>
    must('/v1/issued-documents', { docType, documentDate, currency: 'ILS', language: 'en', customerId: customer.id, pricesIncludeVat: true, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }], ...over }, 201);
  const hours = (n: number) => new Date(h.now().getTime() + n * 3_600_000);
  /** An hour after the documents, or before them. What the partner route POST /v1/payments/{id}/allocations writes. */
  const apply = async (paymentId: string, receivableId: string, amount: string, when: 'after' | 'before' = 'after') => expect(await store.payments.allocate(profileId, paymentId, [{ receivableId, amountMinor: minor(amount) }], hours(when === 'after' ? 1 : -1))).not.toBeNull();
  const applyInApp = (paymentId: string, receivableId: string, amount: string) => must(`/v1/payments/${paymentId}/apply`, { allocations: [{ receivableId, amount }], issue: false }, 200);
  const credit = (receivableId: string, amount: string, effectiveDate: string) => must(`/v1/receivables/${receivableId}/credits`, { amount, reason: 'Discount', reasonCode: 'DISCOUNT', effectiveDate }, 201);
  const vat = async (from: string, to: string): Promise<string> => ((await read(await h.app.request(`/v1/summaries/vat?from=${from}&to=${to}`, { headers: on }))).currencies as Loose[])[0]?.outputVat ?? '0.00';
  const months = async () => ({ september: await vat('2026-09-01', '2026-09-30'), october: await vat('2026-10-01', '2026-10-31'), november: await vat('2026-11-01', '2026-11-30'), year: await vat('2026-01-01', '2026-12-31') });
  const close = async (month: string) => expect((await store.organizations.closeMonth(profileId, month, null, at, { actorId: owner.userId, requestId: null })).kind).toBe('closed');
  /** Two hours pass: past what was applied an hour after the documents. */
  const later = () => h.setNow(hours(2));
  const typed = (amount: string, occurredOn: string) => must('/v1/income', { kind: 'owed', amount, currency: 'ILS', occurredOn, customerId: customer.id }, 201);
  return { typed, later, owed, received, captured, issue, apply, applyInApp, credit, months, close };
}

describe.each(STORES)('output VAT after a later change (MUT-2837, %s)', { timeout: 30_000 }, (_name, store) => {
  it('1: crediting the unpaid part of a charge takes off no VAT that was never counted', async () => {
    const w = await world(store());
    const charge = await w.owed('1180.00', '2026-09-05');
    const payment = await w.received('590.00', '2026-09-20');
    await w.apply(payment.id, charge.id, '590.00', 'before');
    await w.issue('RECEIPT', '2026-09-20', '590.00', { fromEntry: { kind: 'received', id: payment.id } });
    expect(await w.months()).toMatchObject({ september: '90.00', year: '90.00' });
    await w.credit(charge.id, '590.00', '2026-11-05');
    expect(await w.months()).toEqual({ september: '90.00', october: '0.00', november: '0.00', year: '90.00' });
  });

  it("2: the tax invoice of a receipt is not the invoice of a whole other charge its money is put on", async () => {
    const w = await world(store());
    const payment = await w.received('590.00', '2026-09-20');
    const receipt = await w.issue('RECEIPT', '2026-09-20', '590.00', { fromEntry: { kind: 'received', id: payment.id } });
    await w.issue('TAX_INVOICE', '2026-10-10', '590.00', { appliesToDocumentId: receipt.id });
    const reported = await w.months();
    expect(reported.year).toBe('90.00');
    const charge = await w.owed('2950.00', '2026-11-01');
    await w.apply(payment.id, charge.id, '590.00');
    expect(await w.months()).toEqual(reported);
  });

  // 3 and 3c wait for the accountant: the day VAT counts on money paid in advance (MUT-2837).
  it.skip('3: a receipt whose money is put on a charge later leaves its closed month as reported', async () => {
    const w = await world(store());
    const payment = await w.received('590.00', '2026-09-20');
    await w.issue('RECEIPT', '2026-09-20', '590.00', { fromEntry: { kind: 'received', id: payment.id } });
    const reported = await w.months();
    await w.close('2026-09');
    const charge = await w.owed('1180.00', '2026-11-01');
    await w.apply(payment.id, charge.id, '590.00');
    const after = await w.months();
    expect(after.september).toBe(reported.september);
    expect(after.year).toBe('90.00');
  });

  it.skip('3c: the same from the app, for money that had paid part of another charge before its receipt', async () => {
    const w = await world(store());
    const payment = await w.captured('1180.00', '2026-09-20');
    await w.applyInApp(payment.id, (await w.owed('590.00', '2026-09-01')).id, '590.00');
    await w.issue('RECEIPT', '2026-09-20', '1180.00', { fromEntry: { kind: 'received', id: payment.id } });
    const reported = await w.months();
    expect(reported.september).toBe('90.00');
    await w.close('2026-09');
    await w.applyInApp(payment.id, (await w.owed('1180.00', '2026-11-01')).id, '590.00');
    expect(await w.months()).toMatchObject({ september: '90.00', november: '90.00', year: '180.00' });
  });

  it("3b: an invoice-receipt keeps its whole VAT when part of its money is put on a charge later", async () => {
    const w = await world(store());
    const payment = await w.received('1180.00', '2026-09-20');
    await w.issue('TAX_INVOICE_RECEIPT', '2026-09-20', '1180.00', { fromEntry: { kind: 'received', id: payment.id } });
    const reported = await w.months();
    expect(reported).toEqual({ september: '180.00', october: '0.00', november: '0.00', year: '180.00' });
    const charge = await w.owed('590.00', '2026-11-01');
    await w.apply(payment.id, charge.id, '590.00');
    expect(await w.months()).toEqual(reported);
  });

  it('3d: an invoice-receipt for money that had paid part of a charge counts once: that part there, the rest by itself', async () => {
    const w = await world(store());
    const payment = await w.received('1180.00', '2026-09-20');
    await w.apply(payment.id, (await w.owed('590.00', '2026-09-01')).id, '590.00', 'before');
    await w.issue('TAX_INVOICE_RECEIPT', '2026-09-20', '1180.00', { fromEntry: { kind: 'received', id: payment.id } });
    const reported = await w.months();
    expect(reported).toEqual({ september: '180.00', october: '0.00', november: '0.00', year: '180.00' });
    await w.apply(payment.id, (await w.owed('590.00', '2026-11-01')).id, '590.00');
    expect(await w.months()).toEqual(reported);
  });

  it('3f: money with its own tax invoice stays counted once, also after another invoice it paid is credited and it pays a third charge', async () => {
    const w = await world(store());
    const payment = await w.received('590.00', '2026-09-20');
    const receipt = await w.issue('RECEIPT', '2026-09-20', '590.00', { fromEntry: { kind: 'received', id: payment.id } });
    await w.issue('TAX_INVOICE', '2026-10-10', '590.00', { appliesToDocumentId: receipt.id });
    const first = await w.owed('590.00', '2026-11-01');
    await w.apply(payment.id, first.id, '590.00');
    w.later();
    const invoice = await w.issue('TAX_INVOICE', '2026-11-02', '590.00', { fromEntry: { kind: 'owed', id: first.id } });
    expect(await w.months()).toMatchObject({ october: '90.00', november: '90.00', year: '180.00' });
    await w.issue('CREDIT_NOTE', '2026-11-03', '590.00', { originalId: invoice.id, paidPart: { mode: 'KEEP' } });
    expect(await w.months()).toMatchObject({ october: '90.00', november: '0.00', year: '90.00' });
    await w.apply(payment.id, (await w.owed('590.00', '2026-11-04')).id, '590.00');
    expect(await w.months()).toEqual({ september: '0.00', october: '90.00', november: '0.00', year: '90.00' });
  });

  it('MUT-2841: an invoice-receipt keeps its VAT when its money had paid a charge typed without VAT, all or part of it', async () => {
    const w = await world(store());
    const payment = await w.captured('1180.00', '2026-10-05');
    await w.applyInApp(payment.id, (await w.typed('590.00', '2026-10-01')).id, '590.00');
    await w.applyInApp(payment.id, (await w.owed('590.00', '2026-10-01')).id, '590.00');
    await w.issue('TAX_INVOICE_RECEIPT', '2026-10-05', '1180.00', { fromEntry: { kind: 'received', id: payment.id } });
    expect(await w.months()).toEqual({ september: '0.00', october: '180.00', november: '0.00', year: '180.00' });
  });

  it('MUT-2841: a tax invoice for a partly paid charge typed without VAT counts its VAT', async () => {
    const w = await world(store());
    const charge = await w.typed('1180.00', '2026-10-01');
    await w.applyInApp((await w.captured('590.00', '2026-10-05')).id, charge.id, '590.00');
    await w.issue('TAX_INVOICE', '2026-10-06', '1180.00', { fromEntry: { kind: 'owed', id: charge.id } });
    expect(await w.months()).toMatchObject({ october: '180.00', year: '180.00' });
  });

  // Waits for the accountant too, as 3 and 3c: with its tax invoice gone, which day does the receipt's VAT count on?
  it.skip("3e: a receipt's tax invoice credited in full after its money was put on a charge leaves the receipt's closed month as reported", async () => {
    const w = await world(store());
    const payment = await w.received('590.00', '2026-09-20');
    const receipt = await w.issue('RECEIPT', '2026-09-20', '590.00', { fromEntry: { kind: 'received', id: payment.id } });
    const invoice = await w.issue('TAX_INVOICE', '2026-10-10', '590.00', { appliesToDocumentId: receipt.id });
    await w.close('2026-10');
    await w.apply(payment.id, (await w.owed('1180.00', '2026-11-01')).id, '590.00');
    const reported = await w.months();
    expect(reported).toEqual({ september: '0.00', october: '90.00', november: '0.00', year: '90.00' });
    await w.issue('CREDIT_NOTE', '2026-11-05', '590.00', { originalId: invoice.id });
    expect(await w.months()).toMatchObject({ september: '0.00', october: '90.00' });
  });
});
