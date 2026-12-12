import { addDays, type IsoDate } from '../dates.js';
import { isMalafatFirm } from '../personal-profile.js';
import type { CustomerRecord, ExpenseCursor, ExpenseRecord, LedgerStore, Organization, PageCursor, PaymentRecord } from '../repositories/ports.js';
import { isAutomaticOtherCategory } from '../vendors/keys.js';
import type { AiProfileContext } from './ai.js';
import { AI_LINK_MAX_DAYS } from './ai.js';
import { dateRangeOf, paymentText, rowKeyHash, type SuggestCandidate, type SuggestContext } from './suggest.js';
import type { StatementReading } from './types.js';

/**
 * MUT-1361: what one profile's records say about a statement's rows, loaded once per profile. Moved out of
 * routes/bank-statements.ts (MUT-792, MUT-1358) so the read job (the AI step, ADR-535) and the route load the same
 * lists the same way. Reads only; nothing here is logged.
 */

/** A row's rows of the book a suggestion can be checked against: bounded by the statement's own dates. */
export const CANDIDATE_PAGE = 200;
/** The most entries one suggestion pass reads from each list (expenses, clients, payments). */
export const CANDIDATE_MAX = 5_000;
/** Vendors the pass considers: the most recently used. */
export const VENDOR_MAX = 300;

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
export async function loadProfileContext(store: LedgerStore, profile: Organization, readId: string, reading: StatementReading): Promise<ProfileStatementContext> {
  const range = dateRangeOf(reading);
  const hasMoneyIn = reading.transactions.some((t) => !t.amountMinor.startsWith('-'));
  const hashes = [...reading.transactions, ...(reading.undecided ?? [])].map((r) => rowKeyHash(r.rowKey));
  const [prior, ownTails, accounts, expenses, categories, vendorSuggestions, customers, payments] = await Promise.all([
    store.bankStatementReads.priorRowKeys(profile.id, hashes),
    store.bankStatementReads.accountTails(profile.id, readId),
    // MUT-1472: the profile's own cards and accounts are own tails too (a transfer to one is an own transfer).
    store.paymentAccounts.list(profile.id, { includeArchived: false }),
    range
      ? capped<ExpenseRecord, ExpenseCursor>(
          (cursor) => store.expenses.list(profile.id, { from: addDays(range.from, -AI_LINK_MAX_DAYS) as IsoDate, to: addDays(range.to, AI_LINK_MAX_DAYS) as IsoDate }, { limit: CANDIDATE_PAGE, cursor }),
          CANDIDATE_MAX,
        )
      : Promise.resolve([]),
    store.expenseCategories.list(profile.id, { includeArchived: false }),
    store.vendors.search(profile.id, '', VENDOR_MAX),
    hasMoneyIn ? capped<CustomerRecord, PageCursor>((cursor) => store.customers.list(profile.id, { status: 'ACTIVE' }, { limit: CANDIDATE_PAGE, cursor }), CANDIDATE_MAX) : Promise.resolve([]),
    hasMoneyIn ? capped<PaymentRecord, PageCursor>((cursor) => store.payments.list(profile.id, { status: 'POSTED' }, { limit: CANDIDATE_PAGE, cursor }), CANDIDATE_MAX) : Promise.resolve([]),
  ]);
  const liveCategories = new Set(categories.map((x) => x.id));
  const candidates: SuggestCandidate[] = expenses.map((e) => ({ id: e.id, amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, vendor: e.vendor, categoryId: e.categoryId }));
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
      malafat: isMalafatFirm(profile),
    },
    ai: {
      profileId: profile.id,
      vendors: vendorSuggestions.map((v) => ({ id: v.vendor.id, name: v.vendor.canonicalName, categoryId: liveCategoryOf(v.vendor.lastCategoryId) })),
      categories: categories.filter((c) => !isAutomaticOtherCategory(c.name)).map((c) => ({ id: c.id, name: c.name })),
      expenses: candidates,
    },
  };
}
