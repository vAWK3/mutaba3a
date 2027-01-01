import { addDays, type IsoDate } from '../dates.js';
import { malafatBlocksMoney } from '../personal-profile.js';
import { isIsoDate } from '../dates.js';
import { isSupportedCurrency } from '../money.js';
import type { CustomerRecord, ExpenseCursor, ExpenseReceiptRecord, ExpenseRecord, LedgerStore, Organization, PageCursor, PaymentRecord, ReceiptCursor, ReceiptLibraryItem } from '../repositories/ports.js';
import { isAutomaticOtherCategory } from '../vendors/keys.js';
import type { AiProfileContext } from './ai.js';
import { AI_LINK_MAX_DAYS } from './ai.js';
import { CHEQUE_EARLY_DAYS, RECEIVED_CHEQUE_WINDOW_DAYS } from '../books-check/reconcile-config.js';
import type { PersonHistory } from './person-history.js';
import { dateRangeOf, PAYMENT_WINDOW_DAYS, paymentText, rowKeyHash, type SuggestCandidate, type SuggestContext } from './suggest.js';
import type { StatementReading } from './types.js';

/**
 * MUT-1361: what one profile's records say about a statement's rows, loaded once per profile. Moved out of
 * routes/bank-statements.ts (MUT-792, MUT-1358) so the read job (the AI step, ADR-536) and the route load the same
 * lists the same way. Reads only; nothing here is logged.
 */

/** MUT-2768: the history's answer for a row as the rules read it. */
function rowVendorIn(history: PersonHistory, profileId: string, live: ReadonlySet<string>) {
  return (description: string) => {
    const read = history.vendorOf(description);
    return { name: read.certainName, bare: read.vendorName, categoryId: history.categoryOf(description, profileId, live) };
  };
}

/** A row's rows of the book a suggestion can be checked against: bounded by the statement's own dates. */
export const CANDIDATE_PAGE = 200;
/** The most entries one suggestion pass reads from each list (expenses, clients, payments). */
export const CANDIDATE_MAX = 5_000;
/** Vendors the pass considers: the most recently used. */
export const VENDOR_MAX = 300;

/**
 * MUT-1831: a To-review receipt as a link candidate, from what was read off it: a total, a currency MTB3A takes and a
 * date. A credit note is never a purchase (MUT-1799); a receipt missing any of the three can't be matched.
 */
export function receiptCandidate(r: ExpenseReceiptRecord): SuggestCandidate | null {
  const read = r.suggested;
  const total = read?.totalMinor?.value;
  const currency = read?.currency?.value;
  const date = read?.date?.value;
  if (r.documentKind === 'CREDIT_NOTE' || !total || !/^\d+$/.test(total) || BigInt(total) === 0n || !currency || !isSupportedCurrency(currency) || !date || !isIsoDate(date)) return null;
  return { kind: 'receipt', id: r.id, amountMinor: BigInt(total), currency, occurredOn: date, vendor: read?.vendorName?.value ?? null, categoryId: null };
}

/** One list read page by page, stopping at `max` items. */
export async function capped<T, C>(fetchPage: (cursor: C | null) => Promise<{ items: T[]; nextCursor: C | null }>, max: number): Promise<T[]> {
  const all: T[] = [];
  let cursor: C | null = null;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && all.length < max);
  return all.slice(0, max);
}

export interface ProfileStatementContext {
  /** What the rules read (suggest.ts). */
  suggest: SuggestContext;
  /** What the AI step may offer and what a stored AI answer is checked against (ai.ts). */
  ai: AiProfileContext;
}

/**
 * The profile's candidates for `reading`. Expenses are read AI_LINK_MAX_DAYS either side of the statement's dates: the
 * rules only match within 3 (similarity.ts), the AI's wider candidates reach 7.
 */
/**
 * MUT-1391: an agent's lines name no account, so own accounts are not read; the sender's expenses their agent already
 * added and that wait To review count as the same purchase (another person's never show).
 */
export interface StatementContextOptions {
  agentSenderId?: string;
  /** MUT-2558: the caller may read this profile's payments; without it no recorded payment is loaded or offered. */
  canReadPayments?: boolean;
  /** MUT-2768: what the person's own history says of a row's vendor in this profile. */
  history?: PersonHistory | null;
}

export async function loadProfileContext(store: LedgerStore, profile: Organization, readId: string, reading: StatementReading, options: StatementContextOptions = {}): Promise<ProfileStatementContext> {
  const sender = options.agentSenderId;
  const range = dateRangeOf(reading);
  const hasMoneyIn = reading.transactions.some((t) => !t.amountMinor.startsWith('-'));
  const hashes = [...reading.transactions, ...(reading.undecided ?? [])].map((r) => rowKeyHash(r.rowKey));
  const window = range ? { from: addDays(range.from, -AI_LINK_MAX_DAYS) as IsoDate, to: addDays(range.to, AI_LINK_MAX_DAYS) as IsoDate } : null;
  // MUT-2558: money in, or a row that may be; an agent's credits are always skipped, so nothing is loaded for them.
  const mayBeMoneyIn = !sender && options.canReadPayments === true && (hasMoneyIn || (reading.undecided ?? []).length > 0) && !malafatBlocksMoney(profile);
  const [prior, ownTails, accounts, expenses, receipts, categories, vendorSuggestions, customers, payments, recorded, confirmedRows] = await Promise.all([
    store.bankStatementReads.priorRowKeys(profile.id, hashes),
    sender ? Promise.resolve([]) : store.bankStatementReads.accountTails(profile.id, readId),
    // MUT-1472: the profile's own cards and accounts are own tails too (a transfer to one is an own transfer).
    sender ? Promise.resolve([]) : store.paymentAccounts.list(profile.id, { includeArchived: false }),
    window ? capped<ExpenseRecord, ExpenseCursor>((cursor) => store.expenses.list(profile.id, sender ? { ...window, includeToReview: true } : window, { limit: CANDIDATE_PAGE, cursor }), CANDIDATE_MAX) : Promise.resolve([]),
    // MUT-1831: To-review receipts whose read date falls in the same window.
    window
      ? capped<ReceiptLibraryItem, ReceiptCursor>(
          (cursor) => store.expenseReceipts.list(profile.id, { filingStatus: 'TO_REVIEW', invoiceFrom: window.from, invoiceTo: window.to }, { limit: CANDIDATE_PAGE, cursor }),
          CANDIDATE_MAX,
        )
      : Promise.resolve([]),
    store.expenseCategories.list(profile.id, { includeArchived: false }),
    store.vendors.search(profile.id, '', VENDOR_MAX),
    hasMoneyIn ? capped<CustomerRecord, PageCursor>((cursor) => store.customers.list(profile.id, { status: 'ACTIVE' }, { limit: CANDIDATE_PAGE, cursor }), CANDIDATE_MAX) : Promise.resolve([]),
    hasMoneyIn ? capped<PaymentRecord, PageCursor>((cursor) => store.payments.list(profile.id, { status: 'POSTED' }, { limit: CANDIDATE_PAGE, cursor }), CANDIDATE_MAX) : Promise.resolve([]),
    mayBeMoneyIn && range
      ? store.payments.listNotOnStatement(profile.id, {
          receivedFrom: addDays(range.from, -PAYMENT_WINDOW_DAYS) as IsoDate,
          receivedTo: addDays(range.to, PAYMENT_WINDOW_DAYS) as IsoDate,
          chequeFrom: addDays(range.from, -RECEIVED_CHEQUE_WINDOW_DAYS) as IsoDate,
          chequeTo: addDays(range.to, CHEQUE_EARLY_DAYS) as IsoDate,
          limit: CANDIDATE_MAX,
        })
      : Promise.resolve([]),
    range && !sender ? store.bankStatementReads.confirmedRows(profile.id, range, readId) : Promise.resolve([]),
  ]);
  // MUT-2622: only the person's own You has money they paid themselves; a business's statement keeps it as money out.
  const ownPaid = profile.personalOwnerUserId && !sender && hasMoneyIn && range ? await store.ownWithdrawals.listByPerson(profile.personalOwnerUserId, { from: addDays(range.from, -PAYMENT_WINDOW_DAYS) as IsoDate, to: addDays(range.to, PAYMENT_WINDOW_DAYS) as IsoDate }) : [];
  const liveCategories = new Set(categories.map((x) => x.id));
  const candidates: SuggestCandidate[] = [
    ...expenses.filter((e) => e.approval !== 'TO_REVIEW' || e.createdByUserId === sender).map((e) => ({ id: e.id, amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, vendor: e.vendor, categoryId: e.categoryId })),
    ...receipts.flatMap((r) => receiptCandidate(r) ?? []),
  ];
  const liveCategoryOf = (id: string | null) => (id && liveCategories.has(id) ? id : null);
  return {
    suggest: {
      priorKeys: new Map(prior.map((k) => [k.rowKeySha256, { statementMonth: k.statementMonth }])),
      ownTails: new Set([...ownTails, ...accounts.map((a) => a.tail)]),
      candidates,
      vendors: vendorSuggestions.flatMap((v) => {
        const categoryId = liveCategoryOf(v.vendor.lastCategoryId);
        return categoryId ? [{ name: v.vendor.canonicalName, categoryId }] : [];
      }),
      customers: customers.map((x) => ({ id: x.id, name: x.name })),
      payments: payments.flatMap((p) => (p.customerId ? paymentText(p.reference, p.notes).map((text) => ({ customerId: p.customerId as string, text })) : [])),
      malafat: malafatBlocksMoney(profile),
      ...(options.history ? { vendorOf: rowVendorIn(options.history, profile.id, liveCategories) } : {}),
      ...(ownPaid.length > 0 ? { ownPaid: ownPaid.map((w) => ({ amountMinor: w.amountMinor, currency: w.currency, occurredOn: w.occurredOn })) } : {}),
      recorded: recorded.map(({ payment, customerName, cheque }) => ({
        id: payment.id,
        amountMinor: payment.amountMinor - (payment.withheldMinor ?? 0n),
        currency: payment.currency,
        receivedOn: payment.receivedOn,
        customerId: payment.customerId,
        customerName,
        texts: paymentText(payment.reference, payment.notes),
        cheque,
        createdAt: payment.createdAt,
      })),
      confirmedRows,
    },
    ai: {
      profileId: profile.id,
      vendors: vendorSuggestions.map((v) => ({ id: v.vendor.id, name: v.vendor.canonicalName, categoryId: liveCategoryOf(v.vendor.lastCategoryId) })),
      categories: categories.filter((c) => !isAutomaticOtherCategory(c.name)).map((c) => ({ id: c.id, name: c.name })),
      expenses: candidates,
    },
  };
}
