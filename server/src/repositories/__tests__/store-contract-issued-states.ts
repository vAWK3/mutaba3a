import { describe, expect, it } from 'vitest';
import { composeDocument } from '../../issuing/compose.js';
import type { DeliveryState } from '../../issuing/delivery.js';
import { ISSUED_STATE_FILTERS, type IssuedStateFilter } from '../../issuing/document-states.js';
import type { Settlement } from '../../issuing/settlement.js';
import { QUOTE_STATE_FILTERS, QUOTE_STATUS_OF_FILTER, type QuoteStatus } from '../../issuing/quote.js';
import { compareIssued, ISSUED_SORTS } from '../../issuing/list-filter.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, IssuedDocumentFilter, LedgerStore, Organization } from '../ports.js';

const unique = () => Math.random().toString(36).slice(2, 10);
export const statusAt = (ms: number) => new Date(Date.UTC(2026, 10, 22, 10, 0, 0, ms));
const shekels = (n: number): bigint => BigInt(Math.round(n * 100));

export interface StatusFixture {
  id: string;
  settlement: Settlement | null;
  /** Overdue on 2026-12-10 (due 2026-12-09); never on 2026-12-09. */
  overdue: boolean;
  delivery: DeliveryState;
  sendCount: number;
  /** MUT-1975: a quote's status on each of the two days the contract reads (expired from the day after valid-until). */
  quoteStatus?: Record<'2026-12-09' | '2026-12-10', QuoteStatus>;
}

/**
 * MUT-1641: one profile holding every row of the settlement table (MUT-664), partial payments, a bounced cheque (its
 * payment reversed), credit notes, payment requests with their 320s, and FAILED / BOUNCED / SMS / share copies. What
 * each document's state must be is written by hand; the contract and the Postgres parity test both read it.
 */
export async function seedStatusFixtures(store: LedgerStore): Promise<{ org: Organization; other: Organization; userId: string; customerId: string; docs: Record<string, StatusFixture> }> {
  const org = await store.organizations.create({ name: 'States', slug: `states-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({ email: `s-${unique()}@firm.ps`, displayName: 'Basel', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: statusAt(0) });
  const customer = await store.customers.create({ organizationId: org.id, name: 'Acme Digital Ltd.', email: null, phone: null, notes: null }, statusAt(0));
  let clock = 1;
  const tick = () => statusAt((clock += 1));

  const input = (over: Partial<IssueDocumentInput> & { amount?: number }): IssueDocumentInput => {
    const { amount = 1_000, ...rest } = over;
    const docType = over.docType ?? 'TAX_INVOICE';
    const organizationId = over.organizationId ?? org.id;
    return {
      organizationId,
      docType,
      documentDate: '2026-11-22',
      currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: '2026-11-22', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Sprint', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(amount), discountMinor: 0n }] }),
      issuer: { legalName: 'Barmajiyat Ltd.', vatId: '123456789', dealerType: 'COMPANY' },
      customerId: organizationId === org.id ? customer.id : null,
      customer: { name: 'Acme Digital Ltd.' },
      language: 'he',
      style: 'PROFESSIONAL',
      ink: 'BLACK',
      notes: null,
      dueDate: '2026-12-22',
      originalId: null,
      payment: docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT' ? { method: 'BANK', reference: 'TRX-1', receivedOn: '2026-11-22' } : null,
      appliesToDocumentId: null,
      fromEntry: null,
      allocationNumber: null,
      titlePrefix: 'מסמך',
      coreVersion: '1.0.0',
      jurisdiction: 'IL',
      jurisdictionPackVersion: '1.0.0',
      createdByUserId: user.id,
      requestKey: `key-${unique()}`,
      requestId: null,
      ...rest,
    };
  };
  const issue = async (over: Partial<IssueDocumentInput> & { amount?: number }) => {
    const result = await store.issuing.issue(input(over), tick());
    if (result.kind !== 'issued') throw new Error(`expected issued, got ${result.kind}`);
    return result.document;
  };
  const consentFor = (contactKind: 'EMAIL' | 'PHONE', contact: string) => ({ customerId: null, contactKind, contact, state: 'GIVEN' as const, givenAt: statusAt(1), method: 'ELECTRONIC' as const, wordingVersion: 'v1', source: 'test', recordedByUserId: user.id, requestKey: `consent-${unique()}` });
  const send = async (documentId: string, recipient: string, state: 'SENT' | 'DELIVERED' | 'BOUNCED' | 'FAILED') => {
    const contactKind = recipient.startsWith('+') ? ('PHONE' as const) : ('EMAIL' as const);
    const sent = await store.issuing.recordSend(org.id, documentId, { producedByUserId: user.id, requestKey: `send-${unique()}`, contactKind, recipient, consent: consentFor(contactKind, recipient) }, tick());
    if (sent?.kind !== 'recorded') throw new Error('send not recorded');
    await store.issuing.saveDelivery(org.id, documentId, sent.copyIndex, { state }, tick());
  };
  const copy = (documentId: string, channel: string) => store.issuing.recordCopy(org.id, documentId, { producedByUserId: user.id, channel }, tick());
  const fixture = (id: string, settlement: Settlement | null, delivery: DeliveryState = 'NOT_SENT', extra: Partial<StatusFixture> = {}): StatusFixture => ({ id, settlement, overdue: false, delivery, sendCount: 0, ...extra });
  const docs: Record<string, StatusFixture> = {};

  // Tax invoices: open (emailed), partly paid and overdue (its send failed), paid (bounced, then shared), cancelled by a
  // credit note (sent twice), and a bounced cheque: paid by a receipt whose payment was then reversed.
  const invOpen = await issue({});
  await send(invOpen.id, 'dana@example.com', 'DELIVERED');
  docs.invOpen = fixture(invOpen.id, 'OPEN', 'SENT', { sendCount: 1 });

  const invPart = await issue({ dueDate: '2026-12-09' });
  await send(invPart.id, 'dana@example.com', 'FAILED');
  const rcptPart = await issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invPart.id });
  docs.invPart = fixture(invPart.id, 'PARTLY_PAID', 'NOT_SENT', { overdue: true });
  docs.rcptPart = fixture(rcptPart.id, 'PAID');

  const invPaid = await issue({});
  await send(invPaid.id, 'dana@example.com', 'BOUNCED');
  await copy(invPaid.id, 'SHARE');
  const rcptPaid = await issue({ docType: 'RECEIPT', amount: 1_180, appliesToDocumentId: invPaid.id });
  await copy(invPaid.id, 'DOWNLOAD');
  docs.invPaid = fixture(invPaid.id, 'PAID', 'SHARED');
  docs.rcptPaid = fixture(rcptPaid.id, 'PAID');

  const invCancelled = await issue({});
  await send(invCancelled.id, 'dana@example.com', 'SENT');
  await send(invCancelled.id, '+972501234567', 'DELIVERED');
  const cn = await issue({ docType: 'CREDIT_NOTE', amount: 1_000, originalId: invCancelled.id, dueDate: null });
  docs.invCancelled = fixture(invCancelled.id, 'CANCELLED', 'SENT', { sendCount: 2 });
  docs.creditNote = fixture(cn.id, null);

  const invBounced = await issue({ dueDate: '2026-12-09' });
  const rcptBounced = await issue({ docType: 'RECEIPT', amount: 1_180, appliesToDocumentId: invBounced.id });
  await store.payments.reverse(org.id, rcptBounced.paymentId!, 'cheque bounced', tick());
  docs.invBounced = fixture(invBounced.id, 'OPEN', 'NOT_SENT', { overdue: true });
  docs.rcptBounced = fixture(rcptBounced.id, 'PAID');

  // Money documents: an invoice-receipt (texted), one credited in full (refunded), a receipt on its own (shared).
  const itr = await issue({ docType: 'TAX_INVOICE_RECEIPT' });
  await send(itr.id, '+972501234567', 'SENT');
  docs.itr = fixture(itr.id, 'PAID', 'SENT', { sendCount: 1 });
  const itrCredited = await issue({ docType: 'TAX_INVOICE_RECEIPT' });
  const itrNote = await issue({ docType: 'CREDIT_NOTE', amount: 1_000, originalId: itrCredited.id, dueDate: null, paidPart: { mode: 'REFUND', refundedOn: '2026-11-22', method: 'BANK', reference: 'RF-1' } });
  docs.itrCredited = fixture(itrCredited.id, 'CANCELLED');
  docs.itrNote = fixture(itrNote.id, null);
  const receipt = await issue({ docType: 'RECEIPT', customerId: null });
  await copy(receipt.id, 'SHARE');
  docs.receipt = fixture(receipt.id, 'PAID', 'SHARED');
  // MUT-2167 (ADR-642): a receipt first, then the tax invoice for its amount: the 305 stands on no Owed and reads paid.
  const rcptFirst = await issue({ docType: 'RECEIPT', amount: 1_180 });
  const invForReceipt = await issue({ docType: 'TAX_INVOICE', appliesToDocumentId: rcptFirst.id, dueDate: null });
  docs.rcptFirst = fixture(rcptFirst.id, 'PAID');
  docs.invForReceipt = fixture(invForReceipt.id, 'PAID');
  // MUT-2168 (ADR-642): a transaction invoice, the tax invoice for its open amount (it closes the 300), a receipt for part.
  const prInvoiced = await issue({ docType: 'PAYMENT_REQUEST', amount: 1_000 });
  const invForRequest = await issue({ docType: 'TAX_INVOICE', amount: 1_000, appliesToDocumentId: prInvoiced.id, dueDate: null });
  const rcptOnShare = await issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invForRequest.id });
  docs.prInvoiced = fixture(prInvoiced.id, 'PAID');
  docs.invForRequest = fixture(invForRequest.id, 'PARTLY_PAID');
  docs.rcptOnShare = fixture(rcptOnShare.id, 'PAID');
  // MUT-2194 (ADR-642 point 7): each of those tax invoices credited in full: it reads cancelled, the 300 is open again.
  const rcptAgain = await issue({ docType: 'RECEIPT', amount: 1_180 });
  const invForReceiptCredited = await issue({ docType: 'TAX_INVOICE', appliesToDocumentId: rcptAgain.id, dueDate: null });
  const noteForReceipt = await issue({ docType: 'CREDIT_NOTE', originalId: invForReceiptCredited.id, dueDate: null });
  docs.rcptAgain = fixture(rcptAgain.id, 'PAID');
  docs.invForReceiptCredited = fixture(invForReceiptCredited.id, 'CANCELLED');
  docs.noteForReceipt = fixture(noteForReceipt.id, null);
  const prReopened = await issue({ docType: 'PAYMENT_REQUEST' });
  const invForRequestCredited = await issue({ docType: 'TAX_INVOICE', appliesToDocumentId: prReopened.id, dueDate: null });
  const noteForRequest = await issue({ docType: 'CREDIT_NOTE', originalId: invForRequestCredited.id, dueDate: null });
  docs.prReopened = fixture(prReopened.id, 'OPEN');
  docs.invForRequestCredited = fixture(invForRequestCredited.id, 'CANCELLED');
  docs.noteForRequest = fixture(noteForRequest.id, null);

  // Payment requests: open (downloaded only), partly paid by a 320, paid by two 320s,
  // cancelled.
  const pr = (over: Partial<IssueDocumentInput> & { amount?: number } = {}) => issue({ docType: 'PAYMENT_REQUEST', ...over });
  const settle = (requestId: string, amount: number) => issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: requestId, dueDate: null, amount });
  const prOpen = await pr({ dueDate: '2026-12-09' });
  await copy(prOpen.id, 'DOWNLOAD');
  docs.prOpen = fixture(prOpen.id, 'OPEN', 'NOT_SENT', { overdue: true });
  const prPart = await pr({});
  docs.prPartPay = fixture((await settle(prPart.id, 400)).id, 'PAID');
  docs.prPart = fixture(prPart.id, 'PARTLY_PAID');
  const prPaid = await pr({});
  const first = await settle(prPaid.id, 600);
  docs.prPaidFirst = fixture(first.id, 'PAID');
  docs.prPaidSecond = fixture((await settle(prPaid.id, 400)).id, 'PAID');
  docs.prPaid = fixture(prPaid.id, 'PAID');
  const prCancelled = await pr({});
  const cancelled = await store.issuing.cancelPaymentRequest(org.id, prCancelled.id, { reason: null, requestKey: `cx-${unique()}`, userId: user.id }, tick());
  if (cancelled.kind !== 'cancelled') throw new Error('not cancelled');
  docs.prCancelled = fixture(prCancelled.id, 'CANCELLED');

  // MUT-1975: quotes: one open until the 9th (expired on the 10th), one open past both days, one cancelled. No settlement.
  const quote = (validUntil: string) => issue({ docType: 'QUOTE', dueDate: null, validUntil });
  const qExpiring = await quote('2026-12-09');
  docs.quoteExpiring = fixture(qExpiring.id, null, 'NOT_SENT', { quoteStatus: { '2026-12-09': 'OPEN', '2026-12-10': 'EXPIRED' } });
  const qOpen = await quote('2026-12-31');
  await copy(qOpen.id, 'SHARE');
  docs.quoteOpen = fixture(qOpen.id, null, 'SHARED', { quoteStatus: { '2026-12-09': 'OPEN', '2026-12-10': 'OPEN' } });
  const qCancelled = await quote('2026-12-31');
  const cancelledQuote = await store.issuing.cancelPaymentRequest(org.id, qCancelled.id, { reason: 'Lost', requestKey: `cx-${unique()}`, userId: user.id }, tick());
  if (cancelledQuote.kind !== 'cancelled') throw new Error('quote not cancelled');
  docs.quoteCancelled = fixture(qCancelled.id, null, 'NOT_SENT', { quoteStatus: { '2026-12-09': 'CANCELLED', '2026-12-10': 'CANCELLED' } });

  // Another profile's document never counts here.
  await issue({ organizationId: other.id, docType: 'RECEIPT' });
  return { org, other, userId: user.id, customerId: customer.id, docs };
}

/** MUT-1641: the documents list's status filters, counts and log, the same on every store. */
export function describeLedgerStoreIssuedStatesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  async function all(store: LedgerStore, organizationId: string, filter: IssuedDocumentFilter, limit = 4): Promise<string[]> {
    const ids: string[] = [];
    let cursor: { createdAt: Date; id: string } | null = null;
    do {
      const page = await store.issuing.list(organizationId, filter, { limit, cursor });
      ids.push(...page.items.map((d) => d.id));
      cursor = page.nextCursor;
    } while (cursor);
    return ids;
  }
  const expected = (docs: Record<string, StatusFixture>, keep: (f: StatusFixture) => boolean) =>
    Object.values(docs)
      .filter(keep)
      .map((f) => f.id)
      .sort();
  const unpaid = (f: StatusFixture) => f.settlement === 'OPEN' || f.settlement === 'PARTLY_PAID';
  const RULES: Record<IssuedStateFilter, (f: StatusFixture, today: string) => boolean> = {
    unpaid: (f) => unpaid(f),
    overdue: (f, today) => unpaid(f) && f.overdue && today === '2026-12-10',
    paid: (f) => f.settlement === 'PAID',
    cancelled: (f) => f.settlement === 'CANCELLED',
  };

  describe(`${name} LedgerStore issued-document states (MUT-1641)`, () => {
    it('filters by each state and by not sent, together, paged; credit notes only under no state', async () => {
      const store = await makeStore();
      const { org, docs } = await seedStatusFixtures(store);
      for (const today of ['2026-12-09', '2026-12-10']) {
        for (const notSent of [false, true]) {
          const sentRule = (f: StatusFixture) => !notSent || f.delivery === 'NOT_SENT';
          expect((await all(store, org.id, { status: { today, notSent } })).sort()).toEqual(expected(docs, sentRule));
          for (const state of ISSUED_STATE_FILTERS) {
            const got = await all(store, org.id, { status: { today, state, notSent } });
            expect(got.sort(), `${state} notSent=${notSent} today=${today}`).toEqual(expected(docs, (f) => RULES[state](f, today) && sentRule(f)));
          }
        }
      }
    });

    it('MUT-1975: filters quotes by status, in the profile’s day, and never shows one under a settlement state', async () => {
      const store = await makeStore();
      const { org, docs } = await seedStatusFixtures(store);
      for (const today of ['2026-12-09', '2026-12-10'] as const) {
        for (const quoteState of QUOTE_STATE_FILTERS) {
          const got = await all(store, org.id, { status: { today, quoteState } });
          expect(got.sort(), `${quoteState} ${today}`).toEqual(expected(docs, (f) => f.quoteStatus?.[today] === QUOTE_STATUS_OF_FILTER[quoteState]));
        }
        for (const state of ISSUED_STATE_FILTERS) expect(await all(store, org.id, { status: { today, state } })).not.toContain(docs.quoteOpen!.id);
      }
      expect(await store.issuing.counts(org.id, { docType: 'QUOTE' }, { today: '2026-12-10', withNotSent: true })).toMatchObject({ all: 3, unpaid: 0, paid: 0, cancelled: 0, quotes: { open: 1, partly: 0, converted: 0, expired: 1, cancelled: 1 } });
    });

    it('keeps the list newest first and combines with the other filters', async () => {
      const store = await makeStore();
      const { org, docs } = await seedStatusFixtures(store);
      const page = await store.issuing.list(org.id, { docType: 'TAX_INVOICE', status: { today: '2026-12-10', state: 'unpaid' } }, { limit: 50, cursor: null });
      expect(page.items.map((d) => d.id)).toEqual([docs.invForRequest!.id, docs.invBounced!.id, docs.invPart!.id, docs.invOpen!.id]);
      expect(page.nextCursor).toBeNull();
      expect(await store.issuing.list(org.id, { from: '2026-11-23', status: { today: '2026-12-10', state: 'unpaid' } }, { limit: 50, cursor: null })).toEqual({ items: [], nextCursor: null });
    });

    it('counts equal the list totals for every combination, and never carry money', async () => {
      const store = await makeStore();
      const { org, other } = await seedStatusFixtures(store);
      for (const filter of [{}, { docType: 'TAX_INVOICE' as const }, { docType: 'PAYMENT_REQUEST' as const }, { docType: 'QUOTE' as const }]) {
        for (const notSent of [false, true]) {
          const counts = await store.issuing.counts(org.id, filter, { today: '2026-12-10', notSent, withNotSent: true });
          const totals = { all: (await all(store, org.id, { ...filter, status: { today: '2026-12-10', notSent } }, 50)).length } as Record<string, number>;
          for (const state of ISSUED_STATE_FILTERS) totals[state] = (await all(store, org.id, { ...filter, status: { today: '2026-12-10', state, notSent } }, 50)).length;
          totals.notSent = (await all(store, org.id, { ...filter, status: { today: '2026-12-10', notSent: true } }, 50)).length;
          const quotes = {} as Record<string, number>;
          for (const quoteState of QUOTE_STATE_FILTERS) quotes[quoteState] = (await all(store, org.id, { ...filter, status: { today: '2026-12-10', quoteState, notSent } }, 50)).length;
          expect(counts, JSON.stringify({ filter, notSent })).toEqual({ ...totals, quotes });
        }
      }
      expect(await store.issuing.counts(org.id, {}, { today: '2026-12-10', notSent: true, withNotSent: false })).toMatchObject({ all: 34, notSent: null });
      expect(await store.issuing.counts(other.id, {}, { today: '2026-12-10', withNotSent: true })).toEqual({ all: 1, unpaid: 0, overdue: 0, paid: 1, cancelled: 0, notSent: 1, quotes: { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 } });
    });

    it('keeps the documents whose gross is in an amount range, in the list and in the counts (MUT-1988)', async () => {
      const store = await makeStore();
      const { org } = await seedStatusFixtures(store);
      const everything = (await store.issuing.list(org.id, {}, { limit: 100, cursor: null })).items;
      const grosses = [...new Set(everything.map((d) => d.grossMinor))].sort((x, y) => (x < y ? -1 : 1));
      expect(grosses.length).toBeGreaterThan(1);
      const lo = grosses[0]!;
      const hi = grosses[grosses.length - 1]!;
      const mid = grosses[Math.floor(grosses.length / 2)]!;
      for (const range of [{ minMinor: mid }, { maxMinor: mid }, { minMinor: lo, maxMinor: lo }, { minMinor: hi + 1n }]) {
        const want = everything.filter((d) => (range.minMinor === undefined || d.grossMinor >= range.minMinor) && (range.maxMinor === undefined || d.grossMinor <= range.maxMinor));
        expect((await all(store, org.id, { amountRange: range }, 50)).sort(), JSON.stringify(range, (_, v) => (typeof v === 'bigint' ? String(v) : v))).toEqual(want.map((d) => d.id).sort());
        expect((await store.issuing.counts(org.id, { amountRange: range }, { today: '2026-12-10', withNotSent: true })).all).toBe(want.length);
      }
    });

    it('searches the customer name, the number (stored and as shown) and an amount (gross or outstanding), with the other filters (MUT-1635)', async () => {
      const store = await makeStore();
      const { org, docs } = await seedStatusFixtures(store);
      const every = (await all(store, org.id, {}, 50)).length;
      const records = new Map<string, Awaited<ReturnType<typeof store.issuing.list>>['items'][number]>();
      let cursor: { createdAt: Date; id: string } | null = null;
      do {
        const page = await store.issuing.list(org.id, {}, { limit: 50, cursor });
        for (const d of page.items) records.set(d.id, d);
        cursor = page.nextCursor;
      } while (cursor);
      expect(await all(store, org.id, { q: 'ACME dig' }, 50)).toHaveLength(every);
      expect(await all(store, org.id, { q: 'zzz' }, 50)).toEqual([]);
      expect(await all(store, org.id, { q: '100%' }, 50)).toEqual([]);
      const number = records.get(docs.invOpen!.id)!.number;
      expect((await all(store, org.id, { q: String(number) }, 50)).sort()).toEqual([...records.values()].filter((d) => d.number === number).map((d) => d.id).sort());
      const request = records.get(docs.prOpen!.id)!;
      const shown = `pr-${String(request.number).padStart(4, '0')}`;
      expect(await all(store, org.id, { q: shown }, 50)).toEqual([request.id]);
      expect(await all(store, org.id, { q: '1,180' }, 50)).toEqual(expect.arrayContaining([...records.values()].filter((d) => d.grossMinor === 118000n).map((d) => d.id)));
      // The outstanding of the part-paid invoice (1,180 less the 500 receipt) finds it though its gross differs.
      expect(await all(store, org.id, { q: '680.00' }, 50)).toContain(docs.invPart!.id);
      expect(await all(store, org.id, { q: 'acme', status: { today: '2026-12-10', state: 'paid' } }, 50)).toEqual(await all(store, org.id, { status: { today: '2026-12-10', state: 'paid' } }, 50));
      expect(await all(store, org.id, { q: '1180', status: { today: '2026-12-10', state: 'overdue' } }, 50)).toEqual(expect.arrayContaining([docs.invBounced!.id, docs.invPart!.id]));
    });

    it('counts take the search, equal to the list for each chip (MUT-1635)', async () => {
      const store = await makeStore();
      const { org } = await seedStatusFixtures(store);
      for (const q of ['acme', '1180', '680', 'zzz']) {
        const counts = await store.issuing.counts(org.id, { q }, { today: '2026-12-10', withNotSent: true });
        const totals: Record<string, number> = { all: (await all(store, org.id, { q }, 50)).length };
        for (const state of ISSUED_STATE_FILTERS) totals[state] = (await all(store, org.id, { q, status: { today: '2026-12-10', state } }, 50)).length;
        totals.notSent = (await all(store, org.id, { q, status: { today: '2026-12-10', notSent: true } }, 50)).length;
        const quotes = {} as Record<string, number>;
        for (const quoteState of QUOTE_STATE_FILTERS) quotes[quoteState] = (await all(store, org.id, { q, status: { today: '2026-12-10', quoteState } }, 50)).length;
        expect(counts, q).toEqual({ ...totals, quotes });
      }
    });

    it('lists the months that have documents, newest first, with the search and not sent but never the month (MUT-1700)', async () => {
      const store = await makeStore();
      const { org, other } = await seedStatusFixtures(store);
      const byMonth = async (filter: IssuedDocumentFilter) => {
        const out = new Map<string, number>();
        let cursor: { createdAt: Date; id: string } | null = null;
        do {
          const page = await store.issuing.list(org.id, filter, { limit: 50, cursor });
          for (const d of page.items) out.set(d.documentDate.slice(0, 7), (out.get(d.documentDate.slice(0, 7)) ?? 0) + 1);
          cursor = page.nextCursor;
        } while (cursor);
        return [...out].sort(([a], [b]) => b.localeCompare(a)).map(([month, count]) => ({ month, count }));
      };
      expect(await store.issuing.months(org.id, {}, { today: '2026-12-10', notSent: false })).toEqual([{ month: '2026-11', count: 34 }]);
      for (const q of ['acme', '680', 'zzz']) expect(await store.issuing.months(org.id, { q }, { today: '2026-12-10', notSent: false }), q).toEqual(await byMonth({ q }));
      expect(await store.issuing.months(org.id, {}, { today: '2026-12-10', notSent: true })).toEqual(await byMonth({ status: { today: '2026-12-10', notSent: true } }));
      expect(await store.issuing.months(org.id, { docType: 'PAYMENT_REQUEST' }, { today: '2026-12-10', notSent: false })).toEqual(await byMonth({ docType: 'PAYMENT_REQUEST' }));
      expect(await store.issuing.months(other.id, {}, { today: '2026-12-10', notSent: false })).toEqual([{ month: '2026-11', count: 1 }]);
    });

    it('sorts by date or amount and pages every sort with no row missing or repeated (MUT-1635)', async () => {
      const store = await makeStore();
      const { org } = await seedStatusFixtures(store);
      const records = (await store.issuing.list(org.id, {}, { limit: 100, cursor: null })).items;
      for (const sort of ISSUED_SORTS) {
        const want = [...records].sort((a, b) => compareIssued(sort, a, b)).map((d) => d.id);
        for (const limit of [3, 7, 50]) {
          expect(await all(store, org.id, { sort }, limit), `${sort} limit ${limit}`).toEqual(want);
        }
        const filtered = await all(store, org.id, { sort, status: { today: '2026-12-10', state: 'unpaid' } }, 2);
        expect(filtered, `${sort} unpaid`).toEqual(want.filter((id) => filtered.includes(id)));
      }
    });

    it("the log: issue → send → bounce → resend → part payment → credit note, each with time, user and channel; another profile's id is null", async () => {
      const store = await makeStore();
      const { org, other, userId, docs } = await seedStatusFixtures(store);
      const invPart = await store.issuing.documentEvents(org.id, docs.invPart!.id);
      expect(invPart?.map((e) => e.kind)).toEqual(['ISSUED', 'SEND_FAILED', 'PAYMENT']);
      const paid = await store.issuing.documentEvents(org.id, docs.invPaid!.id);
      expect(paid?.map((e) => e.kind)).toEqual(['ISSUED', 'SENT', 'BOUNCED', 'SHARED', 'PAYMENT', 'DOWNLOADED']);
      expect(paid?.[1]).toMatchObject({ actorUserId: userId, channel: 'EMAIL', to: 'dana@example.com', copyIndex: 0 });
      const cancelled = await store.issuing.documentEvents(org.id, docs.invCancelled!.id);
      expect(cancelled?.map((e) => [e.kind, e.channel ?? null])).toEqual([
        ['ISSUED', null],
        ['SENT', 'EMAIL'],
        ['SENT', 'SMS'],
        ['CREDITED', null],
      ]);
      expect(cancelled?.[3]).toMatchObject({ number: 1, amountMinor: shekels(1_180), currency: 'ILS', actorUserId: userId });
      const bounced = await store.issuing.documentEvents(org.id, docs.invBounced!.id);
      expect(bounced?.map((e) => e.kind)).toEqual(['ISSUED', 'PAYMENT', 'PAYMENT_REVERSED']);
      const request = await store.issuing.documentEvents(org.id, docs.prPaid!.id);
      expect(request?.map((e) => [e.kind, e.amountMinor ?? null])).toEqual([
        ['ISSUED', null],
        ['PAYMENT', shekels(708)],
        ['PAYMENT', shekels(472)],
      ]);
      expect((await store.issuing.documentEvents(org.id, docs.prCancelled!.id))?.map((e) => e.kind)).toEqual(['ISSUED', 'CANCELLED']);
      expect(await store.issuing.documentEvents(other.id, docs.invPaid!.id)).toBeNull();
      for (const events of [invPart, paid, cancelled, bounced, request]) {
        const times = events!.map((e) => e.at.getTime());
        expect(times).toEqual([...times].sort((x, y) => x - y));
      }
    });

    it('the log reads write-off, undo and write-off again from the audit trail of the document\'s own Owed, never another document\'s (MUT-1598)', async () => {
      const store = await makeStore();
      const { org, userId, docs } = await seedStatusFixtures(store);
      const doc = (await store.issuing.getById(org.id, docs.invPaid!.id))!;
      // The log orders by the row's time, so each append gets its own millisecond (real write-offs and undos are separate requests).
      const row = async (_n: number, action: string, metadata: Record<string, string>, entityId = doc.receivableId) => {
        await new Promise((resolve) => setTimeout(resolve, 3));
        return store.audit.append({ organizationId: org.id, actorType: 'USER', actorId: userId, action, entityType: 'receivable', entityId, metadata, requestId: null });
      };
      await row(1, 'receivable.written_off', { amount: '118.00', currency: 'ILS' });
      await row(2, 'receivable.write_off_undone', { source: 'undo', amount: '118.00' });
      await row(3, 'receivable.written_off', { amount: '118.00', currency: 'ILS' });
      await row(4, 'receivable.written_off', { amount: '9.00' }, doc.id);
      const events = (await store.issuing.documentEvents(org.id, doc.id))!.filter((e) => e.kind === 'WRITTEN_OFF' || e.kind === 'WRITE_OFF_UNDONE');
      expect(events.map((e) => e.kind)).toEqual(['WRITTEN_OFF', 'WRITE_OFF_UNDONE', 'WRITTEN_OFF']);
      expect(events[0]).toMatchObject({ actorUserId: userId, amountMinor: 11_800n, currency: 'ILS' });
      expect(events[1]).toMatchObject({ source: 'undo' });
    });
  });
}
