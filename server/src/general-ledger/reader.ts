import type { LedgerStore } from '../repositories/ports.js';
import { isWalkInSalesCustomer } from '../customers/walk-in.js';
import type { StatutoryDocType } from '../issuing/types.js';
import { ilStatutoryCode } from '../jurisdictions/il/documents.js';
import { homeTaxId } from '../jurisdictions/il/uniform-file/export.js';
import type { UniformFileLedger } from '../jurisdictions/il/uniform-file/stream.js';
import { decodeEntryCursor, encodeEntryCursor } from '../pagination.js';
import type { IssuedDocumentRecord } from '../repositories/ports.js';
import type { EntryCursor, EntryPage, GlEntryView, GlLine } from './journal.js';
import type { AccountType, ChartSnapshot, GlBooks, SystemRole } from './records.js';
import { isOpening, isYearClose, type ReportAccount, type ReportLine } from './reports.js';
import { dealerTypeOf } from '../tax-identity/business-type.js';
import type { DealerType } from '../issuing/types.js';
import { uniformFileBooksOf } from '../issuing/uniform-file-books.js';
import { EARLIEST_ISSUING_DATE, storeUniformFileSource } from '../issuing/uniform-file-source.js';
import { ISRAEL_STANDARD_VAT_RATES } from '../jurisdictions/il/vat.js';
import {
  BANK, CARDS, CASH, EXPENSE_PAYMENTS, UNCATEGORIZED_EXPENSE, VAT_IN, VAT_OUT, WALK_IN_KEY, WITHHOLDING_RECEIVABLE, WALK_IN_NAME, customerKeyOf, expenseAccount, incomeAccount, type BookAccount,
} from '../jurisdictions/il/uniform-file/accounts.js';
import { inShekels } from '../jurisdictions/il/uniform-file/export.js';
import { buildJournal, type JournalEntry } from '../jurisdictions/il/uniform-file/journal.js';

/**
 * MUT-1164 (general-ledger.md P8): the one way an export reads a profile's journal. A reader answers two things: the accounts the
 * profile can post to (`accounts`) and its journal entries for a range (`entries`). The derived
 * implementation adapts what `buildJournal` makes of the profile's records, nothing more (no second copy of the posting rules).
 * MUT-1289: a profile with open books is read from them (`storedJournalReader`: the journal as posted, on an accrual basis, and
 * `gl_accounts`), from their opening day on; every other profile and range from the derived one.
 */
export type AccountGroup = 'income' | 'vat' | 'money' | 'customers' | 'suppliers' | 'expenses' | 'other';
export const ACCOUNT_GROUPS: readonly AccountGroup[] = ['income', 'vat', 'money', 'customers', 'suppliers', 'expenses', 'other'];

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

async function customerAccounts(store: LedgerStore, organizationId: string): Promise<LedgerAccount[]> {
  const accounts: LedgerAccount[] = [];
  let cursor = null as Parameters<LedgerStore['customers']['list']>[2]['cursor'];
  do {
    const page = await store.customers.list(organizationId, {}, { limit: LIST_PAGE, cursor });
    for (const customer of page.items) accounts.push({ key: customerKeyOf(customer.id), names: same(customer.name), group: 'customers' });
    cursor = page.nextCursor;
  } while (cursor);
  return accounts;
}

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
      return [...accounts, ...(await customerAccounts(store, organizationId))];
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

const PAGE = 500;
const GROUP_OF_ROLE: Partial<Record<SystemRole, AccountGroup>> = {
  VAT_OUTPUT: 'vat', VAT_INPUT: 'vat', CASH: 'money', BANK_DEFAULT: 'money', CARD_CLEARING_DEFAULT: 'money', CHEQUES_IN_HAND: 'money', CHEQUES_ISSUED: 'money', CUSTOMERS_CONTROL: 'customers', SUPPLIERS_CONTROL: 'suppliers',
};
const GROUP_OF_TYPE: Partial<Record<AccountType, AccountGroup>> = { INCOME: 'income', EXPENSE: 'expenses' };

/** What an entry is, in the file's 15 characters (1356). */
const ENTRY_LABELS: Record<string, string> = {
  receivable: 'חיוב לקוח', receivable_write_off: 'חוב אבוד', receivable_credit: 'זיכוי לקוח', payment: 'תקבול', receipt_invoice: 'חשבונית מס', refund: 'החזר ללקוח', bill: 'חשבון ספק', bill_payment: 'תשלום לספק',
  supplier_credit: 'זיכוי מספק', expense: 'הוצאה', conversion: 'המרת מטבע', cheque: 'שיק', own_withdrawal: 'משיכה פרטית',
};
const labelOf = (e: GlEntryView): string => (e.kind === 'REVERSAL' ? 'ביטול פקודה' : e.kind === 'OPENING' ? 'יתרות פתיחה' : e.kind === 'YEAR_CLOSE' ? 'סגירת שנה' : ((e.kind === 'SOURCE' && ENTRY_LABELS[e.sourceType ?? '']) || 'פקודת יומן'));

/** The customers control account is one account per customer to the outside (the file's C100 names it so); the walk-in's hidden client is nobody. */
const customerKeyOn = (organizationId: string, customerId: string | null): string => customerKeyOf(customerId && !isWalkInSalesCustomer(organizationId, customerId) ? customerId : null);

type NumberedDocument = { type: number; number: string; base: { type: number; number: string } | null };

/** The books' own journal, read in the file's order. Documents and customers are asked of the store once each. */
function storedBooks(store: LedgerStore, organizationId: string, chart: ChartSnapshot) {
  const byId = new Map(chart.accounts.map((a) => [a.id, a]));
  const control = chart.accounts.find((a) => a.systemRole === 'CUSTOMERS_CONTROL')?.id;
  const documents = new Map<string, Promise<NumberedDocument | null>>();
  const numbered = (id: string): Promise<NumberedDocument | null> => {
    const known = documents.get(id) ?? read();
    documents.set(id, known);
    return known;
    async function read(): Promise<NumberedDocument | null> {
      const document = await store.issuing.getById(organizationId, id);
      if (!document) return null;
      // Only a credit note cites its base document (MUT-2167).
      const original = document.docType === 'CREDIT_NOTE' && document.originalId ? await store.issuing.getById(organizationId, document.originalId) : null;
      const codeOf = (d: IssuedDocumentRecord) => ({ type: ilStatutoryCode(d.docType as StatutoryDocType), number: String(d.number) });
      return { ...codeOf(document), base: original && codeOf(original) };
    }
  };
  const keyOf = (line: Pick<GlLine, 'accountId' | 'customerId'>): string => (line.accountId === control ? customerKeyOn(organizationId, line.customerId) : byId.get(line.accountId)!.code);

  async function* pages(filter: { from?: string; to: string }): AsyncGenerator<GlEntryView[]> {
    let cursor: EntryCursor | null = null;
    do {
      const page: EntryPage = await store.generalLedger.listEntries(organizationId, filter, { limit: PAGE, cursor, oldestFirst: true });
      yield page.items;
      cursor = page.nextCursor;
    } while (cursor);
  }
  /** What moves in a period: as the trial balance, neither the opening entry nor a year's close. */
  const moves = (e: GlEntryView, from: string) => !isOpening(e, from) && !isYearClose({ kind: e.kind, source: e.sourceType ? { type: e.sourceType, id: e.sourceId! } : null });

  async function toJournal(e: GlEntryView): Promise<JournalEntry> {
    const document = e.documentRef ? await numbered(e.documentRef) : null;
    return {
      date: e.entryDate, enteredAt: e.postedAt, label: labelOf(e),
      ref: document ? { number: document.number, type: document.type } : { number: `${e.fiscalYear}-${e.number}`, type: 0 }, base: document?.base ?? null,
      details: [...(e.memo ?? '')].slice(0, 50).join(''),
      lines: e.lines.map((l) => ({ account: keyOf(l), side: l.debitMinor > 0n ? ('D' as const) : ('C' as const), minor: l.debitMinor + l.creditMinor })),
    };
  }
  return { keyOf, pages, moves, toJournal, control };
}

/** MUT-1289: the stored reader. Its amounts are in the books' home currency. */
export function storedJournalReader(store: LedgerStore): JournalReader {
  return {
    async accounts(organizationId) {
      const { accounts } = await store.generalLedger.read(organizationId);
      const parents = new Set(accounts.map((a) => a.parentId));
      const listed = accounts
        .filter((a) => !parents.has(a.id) && a.systemRole !== 'CUSTOMERS_CONTROL')
        .map((a): LedgerAccount => ({ key: a.code, names: { ar: a.nameAr, en: a.nameEn, he: a.nameHe }, group: GROUP_OF_ROLE[a.systemRole!] ?? GROUP_OF_TYPE[a.type] ?? 'other' }));
      return [...listed, FIXED.find((a) => a.key === WALK_IN_KEY)!, ...(await customerAccounts(store, organizationId))];
    },
    async entries(organizationId, from, to, cursor) {
      const books = storedBooks(store, organizationId, await store.generalLedger.read(organizationId));
      const page = await store.generalLedger.listEntries(organizationId, { from, to }, { limit: PAGE, cursor: cursor ? decodeEntryCursor(cursor) : null, oldestFirst: true });
      const entries: JournalEntry[] = [];
      for (const e of page.items) if (books.moves(e, from)) entries.push(await books.toJournal(e));
      return { entries, nextCursor: page.nextCursor ? encodeEntryCursor(page.nextCursor) : null };
    },
  };
}

/** Whether the stored books answer for this range: open, in shekels, and it starts on their first day or later. */
const storedFrom = (books: GlBooks | null, from: string): boolean => books?.status === 'ACTIVE' && books.homeCurrency === 'ILS' && (books.openingDate === null || from >= books.openingDate);

/** The reader for a profile: its books once they are open, else the journal its records make. */
export function readerFor(store: LedgerStore): JournalReader {
  const [stored, derived] = [storedJournalReader(store), derivedJournalReader(store)];
  const booksOf = async (organizationId: string) => (await store.generalLedger.read(organizationId)).books;
  return {
    accounts: async (organizationId) => ((await booksOf(organizationId))?.status === 'ACTIVE' ? stored : derived).accounts(organizationId),
    entries: async (organizationId, from, to, cursor) => (storedFrom(await booksOf(organizationId), from) ? stored : derived).entries(organizationId, from, to, cursor),
  };
}

const TYPE_GROUPS: Record<AccountType, { code: string; name: string }> = {
  ASSET: { code: '1', name: 'נכסים' }, LIABILITY: { code: '2', name: 'התחייבויות' }, EQUITY: { code: '3', name: 'הון' }, INCOME: { code: '4', name: 'הכנסות' }, EXPENSE: { code: '5', name: 'הוצאות' },
};

/**
 * MUT-1289 (ADR-564 d11): the uniform file's bookkeeping part from the stored books: B100 the entries as posted, B110 the chart
 * with the balances of the trial balance for the same range (the customers control account one row per customer). Null: the
 * books don't answer for the range, and the file is made from the records as before.
 */
export async function uniformFileLedgerOf(store: LedgerStore, organizationId: string, range: { from: string; to: string }): Promise<UniformFileLedger | null> {
  const chart = await store.generalLedger.read(organizationId);
  if (!storedFrom(chart.books, range.from)) return null;
  const books = storedBooks(store, organizationId, chart);
  const opening = new Map<string, bigint>();
  const customerIds = new Set<string>();
  for await (const page of books.pages({ to: range.to })) {
    for (const e of page) {
      const before = isOpening(e, range.from);
      if (!before && !books.moves(e, range.from)) continue;
      for (const l of e.lines) {
        if (l.accountId === books.control && l.customerId) customerIds.add(l.customerId);
        if (before) opening.set(books.keyOf(l), (opening.get(books.keyOf(l)) ?? 0n) + l.debitMinor - l.creditMinor);
      }
    }
  }
  const byId = new Map(chart.accounts.map((a) => [a.id, a]));
  const accounts = new Map(
    chart.accounts.filter((a) => a.id !== books.control).map((a): [string, BookAccount] => {
      const parent = a.parentId ? byId.get(a.parentId) : undefined;
      // 1417 holds four digits.
      return [a.code, { key: a.code, name: a.nameHe, group: parent ? { code: parent.code, name: parent.nameHe } : TYPE_GROUPS[a.type], form6111: a.form6111Code && a.form6111Code.length <= 4 ? a.form6111Code : null, pnl: a.type === 'INCOME' || a.type === 'EXPENSE' }];
    }),
  );
  const customers = new Map<string, { name: string; address: string | null; taxId: string | null }>();
  for (const id of customerIds) {
    const customer = isWalkInSalesCustomer(organizationId, id) ? null : await store.customers.getById(organizationId, id);
    if (customer) customers.set(customerKeyOn(organizationId, id), { name: customer.name, address: customer.address, taxId: homeTaxId({ taxId: customer.taxId, country: customer.country }) });
  }
  return {
    accounts, opening, customers,
    async *entries() {
      for await (const page of books.pages(range)) {
        const entries: JournalEntry[] = [];
        for (const e of page) if (books.moves(e, range.from)) entries.push(await books.toJournal(e));
        yield entries;
      }
    },
  };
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
