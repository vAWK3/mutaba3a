import type { LedgerFacts } from './audit.js';
import type { ReportFilter, ReportLine } from './reports.js';
import type { ManualJournalTx } from './manual.js';
import type { EntryFilter, EntryPaging, EntryPage, GlEntryView, SourceRef } from './journal.js';
import type { SyncOptions, SyncResult } from './engine.js';
import type { ReplayTx } from './replay/records.js';
import type { PartnerJournalTx, PartnerLedgerEvent } from './partner-events/records.js';

/** MUT-1280 (epic MUT-1277, ADR-564; `.claude/designs/general-ledger.md` §6 T2-T4): the books row, the chart and the mappings. */
export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const SYSTEM_ROLES = [
  'CUSTOMERS_CONTROL', 'SUPPLIERS_CONTROL', 'VAT_OUTPUT', 'VAT_INPUT', 'CASH', 'BANK_DEFAULT', 'CARD_CLEARING_DEFAULT', 'CHEQUES_IN_HAND', 'CHEQUES_ISSUED',
  'WITHHOLDING_RECEIVABLE', 'INCOME_DEFAULT', 'INCOME_EXEMPT', 'EXPENSE_UNCATEGORISED', 'BAD_DEBTS', 'FX_DIFFERENCE', 'ROUNDING', 'RETAINED_EARNINGS', 'OPENING_BALANCES', 'SUSPENSE',
] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Accounts a manual entry may not touch (T12): their balances are kept by the records behind them. */
export const CONTROL_ROLES: ReadonlySet<SystemRole> = new Set(['CUSTOMERS_CONTROL', 'SUPPLIERS_CONTROL', 'VAT_OUTPUT', 'VAT_INPUT', 'CHEQUES_IN_HAND', 'CHEQUES_ISSUED', 'RETAINED_EARNINGS', 'OPENING_BALANCES']);

export const BOOKS_STATUSES = ['REPLAYING', 'ACTIVE'] as const;
export type BooksStatus = (typeof BOOKS_STATUSES)[number];

export const MAPPING_KINDS = ['EXPENSE_CATEGORY', 'PAYMENT_ACCOUNT', 'INCOME_RATE', 'PAYMENT_METHOD', 'PARTNER_EVENT'] as const;
export type MappingKind = (typeof MAPPING_KINDS)[number];

export const PAYMENT_METHOD_KEYS = ['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER'] as const;
export type PaymentMethodKey = (typeof PAYMENT_METHOD_KEYS)[number];

export interface GlBooks {
  organizationId: string;
  status: BooksStatus;
  homeCurrency: string;
  /** The dealer type whose template seeded the chart. */
  template: string;
  /** Null while the replay (MUT-1283) has not finished. */
  activatedAt: Date | null;
  /** MUT-1283: the first day the books cover; earlier records are inside the opening entry. Null: opened with no history. */
  openingDate: string | null;
  createdAt: Date;
}

export interface GlAccount {
  id: string;
  organizationId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  nameHe: string;
  type: AccountType;
  /** Grouping only: lines post to leaves. */
  parentId: string | null;
  form6111Code: string | null;
  systemRole: SystemRole | null;
  allowManual: boolean;
  archivedAt: Date | null;
  version: number;
}

export interface GlMapping {
  organizationId: string;
  kind: MappingKind;
  key: string;
  accountId: string;
  version: number;
}

/** MUT-1285: a closed year. Reopening it removes the row. */
export interface GlFiscalYear {
  organizationId: string;
  year: number;
  closedAt: Date;
  /** Null: the year had no income and no expense. */
  closingEntryId: string | null;
}
/** The `sourceType` of a closing entry and of its reversal; `sourceId` is the closing entry's own id. */
export const YEAR_CLOSE_SOURCE = 'year_close';

export interface ChartSnapshot {
  /** The profile's default currency now (what opening books copies). Null: no such profile. */
  defaultCurrency: string | null;
  books: GlBooks | null;
  /** By code. */
  accounts: GlAccount[];
  mappings: GlMapping[];
  /** Accounts with journal lines: never deleted, only archived. MUT-1281's `gl_lines`. */
  usedAccountIds: ReadonlySet<string>;
}

export interface ChartChange {
  openBooks?: GlBooks;
  /** Inserted or replaced by id. */
  putAccounts?: readonly GlAccount[];
  deleteAccountIds?: readonly string[];
  putMappings?: readonly GlMapping[];
  deleteMappings?: readonly Pick<GlMapping, 'kind' | 'key'>[];
}

/**
 * `store.generalLedger`. Every rule lives in one pure `decide` (service.ts): `change` runs it under the organization's row
 * lock on a fresh snapshot and applies what it returns, so both stores enforce the same rules and two writes never interleave.
 * A `decide` that throws writes nothing.
 */
export interface GeneralLedgerRepository {
  read(organizationId: string): Promise<ChartSnapshot>;
  change<T>(organizationId: string, decide: (snapshot: ChartSnapshot) => { change: ChartChange; result: T }): Promise<T>;
  /** MUT-1281: the journal, newest first; MUT-1289: or oldest first, for a file. */
  listEntries(organizationId: string, filter: EntryFilter, page: EntryPaging): Promise<EntryPage>;
  getEntry(organizationId: string, id: string): Promise<GlEntryView | null>;
  /**
   * MUT-1281: posts these records in a transaction of its own (engine.ts `syncSources`). Money writes post inside their own
   * transaction instead; this is for the replay (MUT-1283) and books check (MUT-1284). A store with no posting (local mode,
   * GENERAL_LEDGER off) posts nothing.
   */
  sync(organizationId: string, refs: readonly SourceRef[], options: SyncOptions): Promise<SyncResult>;
  /** MUT-1284: books check's dry run of the rules against the live entries. Null: nothing posts, or the books are not ACTIVE. */
  audit(organizationId: string): Promise<LedgerFacts | null>;
  /** MUT-1287: every line dated up to the filter's `to`, for the reports to add up. */
  reportLines(organizationId: string, filter: ReportFilter): Promise<ReportLine[]>;
  /** MUT-1286: one transaction on the journal for a hand-written entry or its reversal (manual.ts). All or nothing. */
  manual<T>(organizationId: string, work: (tx: ManualJournalTx) => Promise<T>): Promise<T>;
  /** MUT-1283: one batch of the replay (replay/), or its dry run, in one transaction. */
  replay<T>(organizationId: string, work: (tx: ReplayTx) => Promise<T>): Promise<T>;
  /** MUT-1290: one transaction on the journal for a partner app's event (partner-events/post.ts). All or nothing. */
  partner<T>(organizationId: string, work: (tx: PartnerJournalTx) => Promise<T>): Promise<T>;
  /** MUT-1290: the events waiting for a mapping, oldest first. */
  heldPartnerEvents(organizationId: string): Promise<PartnerLedgerEvent[]>;
}
