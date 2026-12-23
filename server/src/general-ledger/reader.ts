import type { LedgerStore } from '../repositories/ports.js';
import type { ReportAccount, ReportLine } from './reports.js';
import { dealerTypeOf } from '../tax-identity/business-type.js';
import type { DealerType } from '../issuing/types.js';
import { uniformFileBooksOf } from '../issuing/uniform-file-books.js';
import { EARLIEST_ISSUING_DATE, storeUniformFileSource } from '../issuing/uniform-file-source.js';
import { ISRAEL_STANDARD_VAT_RATES } from '../jurisdictions/il/vat.js';
import {
  BANK, CARDS, CASH, EXPENSE_PAYMENTS, UNCATEGORIZED_EXPENSE, VAT_IN, VAT_OUT, WALK_IN_KEY, WITHHOLDING_RECEIVABLE, WALK_IN_NAME, customerKeyOf, expenseAccount, incomeAccount,
} from '../jurisdictions/il/uniform-file/accounts.js';
import { inShekels } from '../jurisdictions/il/uniform-file/export.js';
import { buildJournal, type JournalEntry } from '../jurisdictions/il/uniform-file/journal.js';

/**
 * MUT-1164 (general-ledger.md P8): the one way an export reads a profile's journal. A reader answers two things: the accounts the
 * profile can post to (`accounts`) and its journal entries for a range (`entries`). Today there is one implementation, the
 * derived one: it adapts what `buildJournal` makes of the profile's records, nothing more (no second copy of the posting rules).
 * MUT-1289 adds the stored implementation (the books' own journal and `gl_accounts`) and the books-open switch in `readerFor`.
 */
export type AccountGroup = 'income' | 'vat' | 'money' | 'customers' | 'suppliers' | 'expenses';
export const ACCOUNT_GROUPS: readonly AccountGroup[] = ['income', 'vat', 'money', 'customers', 'suppliers', 'expenses'];

export interface LedgerAccount {
  /** The reader's account key: a `gl_accounts.code` with books open, else the derived key (accounts.ts). */
  key: string;
  names: { ar: string; en: string; he: string };
  group: AccountGroup;
}

export interface JournalPage {
  entries: JournalEntry[];
  /** Null when this is the last page. */
  nextCursor: string | null;
}

export interface JournalReader {
  accounts(organizationId: string): Promise<LedgerAccount[]>;
  entries(organizationId: string, from: string, to: string, cursor?: string | null): Promise<JournalPage>;
}

const named = (he: string, ar: string, en: string) => ({ ar, en, he });
const same = (name: string) => ({ ar: name, en: name, he: name });
const LIST_PAGE = 500;

const FIXED: readonly LedgerAccount[] = [
  { key: CASH.key, names: named(CASH.name, 'الصندوق', 'Cash'), group: 'money' },
  { key: BANK.key, names: named(BANK.name, 'البنك', 'Bank'), group: 'money' },
  { key: CARDS.key, names: named(CARDS.name, 'بطاقات الائتمان', 'Credit cards'), group: 'money' },
  { key: VAT_OUT.key, names: named(VAT_OUT.name, 'ضريبة المخرجات', 'Output VAT'), group: 'vat' },
  { key: VAT_IN.key, names: named(VAT_IN.name, 'ضريبة المدخلات', 'Input VAT'), group: 'vat' },
  { key: EXPENSE_PAYMENTS.key, names: named(EXPENSE_PAYMENTS.name, 'الموردون', 'Suppliers'), group: 'suppliers' },
  { key: UNCATEGORIZED_EXPENSE.key, names: named(UNCATEGORIZED_EXPENSE.name, 'مصروفات بلا تصنيف', 'Uncategorized expenses'), group: 'expenses' },
  { key: WALK_IN_KEY, names: named(WALK_IN_NAME, 'عميل عابر', 'Walk-in customer'), group: 'customers' },
];

const incomeAccounts = (): LedgerAccount[] =>
  [0, ...new Set(ISRAEL_STANDARD_VAT_RATES.map((r) => r.rateBasisPoints))].map((rate) => {
    const account = incomeAccount(rate);
    return { key: account.key, names: rate === 0 ? named(account.name, 'إيرادات معفاة', 'Exempt income') : named(account.name, `إيرادات ${rate / 100}%`, `Income ${rate / 100}%`), group: 'income' as const };
  });

export async function dealerTypeOfProfile(store: LedgerStore, organizationId: string): Promise<DealerType> {
  const issuer = await store.issuing.getIssuer(organizationId);
  if (issuer) return issuer.dealerType;
  const identity = await store.taxIdentities.get(organizationId);
  return identity?.businessType ? dealerTypeOf(identity.businessType) : 'LICENSED';
}

/** The derived reader: today's behaviour, the profile's documents and expenses read through `buildJournal`. */
export function derivedJournalReader(store: LedgerStore): JournalReader {
  return {
    async accounts(organizationId) {
      const accounts: LedgerAccount[] = [...FIXED, ...incomeAccounts()];
      for (const category of await store.expenseCategories.list(organizationId, { includeArchived: true })) {
        const account = expenseAccount(category.id, category.name);
        accounts.push({ key: account.key, names: same(account.name), group: 'expenses' });
      }
      let cursor = null as Parameters<LedgerStore['customers']['list']>[2]['cursor'];
      do {
        const page = await store.customers.list(organizationId, {}, { limit: LIST_PAGE, cursor });
        for (const customer of page.items) accounts.push({ key: customerKeyOf(customer.id), names: same(customer.name), group: 'customers' });
        cursor = page.nextCursor;
      } while (cursor);
      return accounts;
    },

    // The derived journal is built for the whole range at once (one page); MUT-1289's stored reader pages for real.
    async entries(organizationId, from, to) {
      const range = { from: from < EARLIEST_ISSUING_DATE ? EARLIEST_ISSUING_DATE : from, to };
      const [dealerType, books] = await Promise.all([dealerTypeOfProfile(store, organizationId), uniformFileBooksOf(store, organizationId, range)]);
      const shared = { dealerType, categories: books.categories, refunds: books.refunds };
      const entries: JournalEntry[] = [];
      for await (const page of storeUniformFileSource(store, organizationId, range).journalOrder()) {
        entries.push(...buildJournal({ ...shared, documents: page.documents.map(inShekels), expenses: [], settled: page.settled, originals: page.originals }).entries);
      }
      entries.push(...buildJournal({ ...shared, documents: [], expenses: books.expenses, settled: { has: () => false }, originals: new Map() }).entries);
      // Stable: a day's documents stay ahead of its expenses.
      entries.sort((a, b) => a.date.localeCompare(b.date));
      return { entries, nextCursor: null };
    },
  };
}

/** The reader for a profile: the derived one until MUT-1289 adds the stored reader and the books-open switch. */
export function readerFor(store: LedgerStore): JournalReader {
  return derivedJournalReader(store);
}

/**
 * MUT-1287: the cash view of a profile (ADR-422's rules, through the derived reader above) as report lines, in shekels.
 * An account is named by its derived key.
 */
export async function cashReportSource(store: LedgerStore, organizationId: string, to: string): Promise<{ accounts: ReportAccount[]; lines: ReportLine[] }> {
  const reader = derivedJournalReader(store);
  const [listed, page] = await Promise.all([reader.accounts(organizationId), reader.entries(organizationId, EARLIEST_ISSUING_DATE, to)]);
  const typeOf = (a: LedgerAccount) =>
    a.group === 'income' ? 'INCOME' : a.group === 'expenses' ? 'EXPENSE' : a.group === 'suppliers' || a.key === VAT_OUT.key ? 'LIABILITY' : 'ASSET';
  const withholding: LedgerAccount = { key: WITHHOLDING_RECEIVABLE.key, names: named(WITHHOLDING_RECEIVABLE.name, 'ضريبة مقتطعة من المصدر', 'Withholding tax receivable'), group: 'money' };
  const accounts = [...listed, withholding].map((a) => ({ id: a.key, code: null, names: a.names, type: typeOf(a), systemRole: null }) satisfies ReportAccount);
  const lines = page.entries.flatMap((entry, i) =>
    entry.lines.map((l, lineNo): ReportLine => ({
      entryId: `${entry.ref.type}:${entry.ref.number}`, entryDate: entry.date, number: i + 1, lineNo: lineNo + 1, accountId: l.account,
      debitMinor: l.side === 'D' ? l.minor : 0n, creditMinor: l.side === 'C' ? l.minor : 0n, kind: 'SOURCE', memo: entry.details || entry.label, source: null,
    })),
  );
  return { accounts, lines };
}
