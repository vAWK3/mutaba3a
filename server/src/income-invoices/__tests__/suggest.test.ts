import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { IncomeInvoiceRecord, JsonObject, LedgerStore } from '../../repositories/ports.js';
import { CANDIDATE_QUERY_LIMIT, suggestionFor } from '../suggest.js';
import { documentEntry } from './issued-fixture.js';

const T0 = new Date(Date.UTC(2026, 11, 5, 9, 0, 0));
const TODAY = '2026-12-05';
const shekels = (n: number): bigint => BigInt(Math.round(n * 100));
const field = <T>(value: T) => ({ value, source: 'ocr', confidence: 0.9 });

/** Every repository call the matcher makes, with its arguments. */
function spied(store: LedgerStore) {
  const calls: Array<{ call: string; args: unknown[] }> = [];
  const proxy = new Proxy(store, {
    get(target, repo: string) {
      const real = (target as unknown as Record<string, unknown>)[repo];
      if (!real || typeof real !== 'object') return real;
      return new Proxy(real, {
        get(r, method: string) {
          const fn = (r as Record<string, unknown>)[method];
          if (typeof fn !== 'function') return fn;
          return (...args: unknown[]) => {
            calls.push({ call: `${repo}.${method}`, args });
            return (fn as (...a: unknown[]) => unknown).apply(r, args);
          };
        },
      });
    },
  });
  return { store: proxy, calls };
}

describe('MUT-507 suggestionFor: matching an inbox item against the memory store', () => {
  let store: MemoryLedgerStore;
  let orgId: string;
  let userId: string;
  let acme: { id: string };
  let galil: { id: string };

  beforeEach(async () => {
    store = new MemoryLedgerStore();
    const org = await store.organizations.create({ name: 'Shop', slug: `shop-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    orgId = org.id;
    const { user } = await store.users.create({ email: `s4-${randomUUID().slice(0, 8)}@shop.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `p-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    userId = user.id;
    acme = await store.customers.create({ organizationId: orgId, name: 'Acme Digital Ltd.', email: null, phone: null, notes: null, taxId: '514141414' }, T0);
    galil = await store.customers.create({ organizationId: orgId, name: 'Galil Services', email: null, phone: null, notes: null }, T0);
  });

  const owed = (customerId: string, gross: number, postingDate = '2026-12-01', currency = 'ILS') =>
    store.receivables.createAdjustment({ organizationId: orgId, customerId, projectId: null, currency, netMinor: shekels(gross), vatMinor: 0n, grossMinor: shekels(gross), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-31', postingDate, postedAt: T0, createdByUserId: userId, requestId: null }, T0);
  const paid = async (customerId: string | null, amount: number, receivedOn: string, captureSource: string | null = null) =>
    (await store.payments.capture({ organizationId: orgId, customerId, projectId: null, currency: 'ILS', amountMinor: shekels(amount), receivedOn, method: 'BANK', notes: null, createdByUserId: userId, requestId: null, captureSource }, T0)).payment;
  const link = (entryKind: 'OWED' | 'RECEIVED', entryId: string, number: string) => {
    const attachmentId = randomUUID();
    return store.issuing.attachExternal(
      { organizationId: orgId, entryKind, entryId, attachmentId, number, documentDate: '2026-11-20', createdByUserId: userId, createdAt: T0 },
      { filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${orgId}/${attachmentId}`, customerId: null, paymentId: entryKind === 'RECEIVED' ? entryId : null, requestId: null },
    );
  };
  const item = (read: JsonObject | null, over: Partial<IncomeInvoiceRecord> = {}): IncomeInvoiceRecord =>
    ({ id: randomUUID(), organizationId: orgId, status: 'TO_REVIEW', readStatus: 'DONE', read, edited: null, docType: 'TAX_INVOICE', billToYou: false, ...over }) as IncomeInvoiceRecord;
  const reading = (over: { number?: string | null; gross?: number; date?: string | null; name?: string | null; registration?: string | null } = {}): JsonObject =>
    ({
      readerVersion: 'invoice-1',
      number: over.number === null ? null : field(over.number ?? `INV-${randomUUID().slice(0, 6)}`),
      documentDate: over.date === null ? null : field(over.date ?? '2026-12-01'),
      currency: field('ILS'),
      grossMinor: field(shekels(over.gross ?? 1_170).toString()),
      billedTo: { name: over.name === null ? null : field(over.name ?? 'Acme Digital Ltd'), registrationNo: over.registration ? field(over.registration) : null },
    }) as unknown as JsonObject;
  const ids = (s: Awaited<ReturnType<typeof suggestionFor>>) => s?.candidates.map((c) => `${c.entryKind}:${c.entryId}`);

  it('is null until the item is read', async () => {
    expect(await suggestionFor(store, item(null, { readStatus: 'PENDING' }), TODAY)).toBeNull();
    expect(await suggestionFor(store, item(null, { readStatus: 'NONE' }), TODAY)).toBeNull();
  });

  it('a tax invoice: the client by registration number, its open Owed of that gross, never one linked or MTB3A-invoiced; one bounded query per kind', async () => {
    const free = await owed(acme.id, 1_170, '2026-11-28');
    const nearest = await owed(acme.id, 1_170, '2026-12-01');
    const linked = await owed(acme.id, 1_170);
    await link('OWED', linked.id, 'OLD-1');
    const invoiced = await owed(acme.id, 1_170);
    await documentEntry(store, { organizationId: orgId, customerId: acme.id, userId, entry: { kind: 'receivable', id: invoiced.id }, amountMinor: shekels(1_170), at: T0 });
    const otherClient = await owed(galil.id, 1_170, '2026-12-01');
    await owed(acme.id, 1_172);
    await owed(acme.id, 1_170, '2026-12-01', 'USD');

    const spy = spied(store);
    const s = await suggestionFor(spy.store, item(reading({ registration: '514141414', name: 'Someone Else' })), TODAY);
    expect(s?.action).toBe('attach');
    expect(ids(s)).toEqual([`OWED:${nearest.id}`, `OWED:${free.id}`, `OWED:${otherClient.id}`]);

    const lists = spy.calls.filter((c) => c.call.endsWith('.list'));
    expect(lists.map((c) => c.call)).toEqual(['receivables.list']);
    expect(lists[0]!.args[1]).toEqual({ status: 'OPEN', origin: 'ADJUSTMENT', currency: 'ILS', amountRange: { minMinor: shekels(1_170) - 100n, maxMinor: shekels(1_170) + 100n } });
    expect(lists[0]!.args[2]).toEqual({ limit: CANDIDATE_QUERY_LIMIT, cursor: null });
    expect(spy.calls.map((c) => c.call).sort()).toEqual(['customers.findByTaxId', 'incomeInvoices.matchFacts', 'issuing.liveExternal', 'receivables.list']);
  });

  it('an invoice-receipt: the payment a bank statement recorded within ±14 days, never one outside it, linked or receipted by MTB3A', async () => {
    const statement = await paid(null, 1_170, '2026-12-10', 'statement');
    await paid(acme.id, 1_170, '2026-12-16');
    const linked = await paid(acme.id, 1_170, '2026-12-01');
    await link('RECEIVED', linked.id, 'OLD-2');
    const receipted = await paid(acme.id, 1_170, '2026-12-01');
    await documentEntry(store, { organizationId: orgId, customerId: acme.id, userId, entry: { kind: 'payment', id: receipted.id }, amountMinor: shekels(1_170), at: T0 });

    const spy = spied(store);
    const s = await suggestionFor(spy.store, item(reading(), { docType: 'INVOICE_RECEIPT' }), TODAY);
    expect(s).toEqual({ action: 'attach', candidates: [{ entryKind: 'RECEIVED', entryId: statement.id }] });
    const lists = spy.calls.filter((c) => c.call.endsWith('.list'));
    expect(lists.map((c) => c.call)).toEqual(['payments.list']);
    expect(lists[0]!.args[1]).toEqual({ status: 'POSTED', currency: 'ILS', amountRange: { minMinor: shekels(1_170) - 100n, maxMinor: shekels(1_170) + 100n }, receivedAfter: '2026-11-17', receivedBefore: '2026-12-15' });
  });

  it("a receipt for an invoice already recorded settles that client's Owed (client by folded name), and adds nothing twice", async () => {
    const invoice = await owed(acme.id, 3_000, '2026-11-01');
    await link('OWED', invoice.id, 'TI-77');
    await owed(galil.id, 3_000, '2026-12-01');
    const s = await suggestionFor(store, item(reading({ name: 'ACME digital ltd' }), { docType: 'RECEIPT' }), TODAY);
    expect(s).toEqual({ action: 'settle', candidates: [{ entryKind: 'OWED', entryId: invoice.id }] });
  });

  it("a credit note offers the client's open Owed with enough outstanding", async () => {
    const big = await owed(acme.id, 500);
    await owed(acme.id, 100);
    const s = await suggestionFor(store, item(reading({ gross: 200, registration: '514141414' }), { docType: 'CREDIT_NOTE' }), TODAY);
    expect(s).toEqual({ action: 'credit', candidates: [{ entryKind: 'OWED', entryId: big.id }] });
  });

  it('the same number on a live link of the profile is a duplicate', async () => {
    const earlier = await owed(acme.id, 1_170);
    await link('OWED', earlier.id, 'INV-3381');
    expect(await suggestionFor(store, item(reading({ number: 'INV-3381' })), TODAY)).toEqual({ action: 'duplicate', candidates: [{ entryKind: 'OWED', entryId: earlier.id }] });
  });

  it('a walk-in receipt goes to the daily total and a bill to this business to receipts, with no list read', async () => {
    await paid(null, 1_170, '2026-12-01');
    const walkIn = spied(store);
    expect(await suggestionFor(walkIn.store, item(reading({ name: null }), { docType: 'RECEIPT' }), TODAY)).toEqual({ action: 'daily', candidates: [] });
    expect(walkIn.calls.map((c) => c.call)).toEqual(['incomeInvoices.matchFacts']);
    const bill = spied(store);
    expect(await suggestionFor(bill.store, item(reading(), { billToYou: true }), TODAY)).toEqual({ action: 'move_to_receipts', candidates: [] });
    expect(bill.calls).toEqual([]);
  });

  it("a person's corrections are what is matched", async () => {
    const target = await owed(galil.id, 2_000);
    const s = await suggestionFor(store, item(reading(), { edited: { grossMinor: shekels(2_000).toString(), billedToName: 'Galil Services' } }), TODAY);
    expect(s).toEqual({ action: 'attach', candidates: [{ entryKind: 'OWED', entryId: target.id }] });
  });
});
