import type { SystemRole, MappingKind } from './records.js';

/** MUT-1281 (epic MUT-1277, ADR-564; general-ledger.md T5, T6): the journal's records and what a posting rule proposes. */
export const ENTRY_KINDS = ['SOURCE', 'REVERSAL', 'MANUAL', 'OPENING', 'YEAR_CLOSE', 'PARTNER'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const ACTOR_TYPES = ['USER', 'ACCOUNTANT', 'SYSTEM', 'PARTNER'] as const;
export type GlActorType = (typeof ACTOR_TYPES)[number];

/**
 * The records that post, in the order a transaction's postings run: a record comes after the ones whose entries its own
 * lines read (a payment settles an income at that income's home value). `receipt_invoice` is the VAT of a tax invoice issued for money already received.
 */
export const SOURCE_TYPES = [
  'receivable', 'receivable_write_off', 'receivable_credit', 'bill', 'expense', 'supplier_credit', 'conversion', 'payment', 'receipt_invoice', 'bill_payment', 'refund', 'cheque', 'own_withdrawal',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export interface SourceRef {
  type: SourceType;
  id: string;
}
/** MUT-1283: a record with the day and the currencies it moves money in, to replay in order and to fetch rates for. */
export interface DatedRef extends SourceRef {
  date: string;
  currencies: readonly string[];
}
export const refKey = (ref: SourceRef): string => `${ref.type}:${ref.id}`;

/** What a line is about, for the account card's filters. Plain ids, no foreign keys. */
export interface LineDimensions {
  customerId?: string | null;
  vendorId?: string | null;
  projectId?: string | null;
  employeeId?: string | null;
  paymentAccountId?: string | null;
  branchKey?: string | null;
  deviceKey?: string | null;
}
export const DIMENSION_KEYS = ['customerId', 'vendorId', 'projectId', 'employeeId', 'paymentAccountId', 'branchKey', 'deviceKey'] as const;

export interface GlLine extends Required<LineDimensions> {
  lineNo: number;
  accountId: string;
  /** Home currency; exactly one of the two is above 0. */
  debitMinor: bigint;
  creditMinor: bigint;
  originalMinor: bigint;
  originalCurrency: string;
  /** Home currency per 1 of the original, 8 decimals; 1 in the home currency. */
  rate: string;
  /** ECB, BOI, document, record (the settled record's own value), or stale. Null in the home currency. */
  rateSource: string | null;
  rateDate: string | null;
  memo: string | null;
}

export interface GlEntry {
  id: string;
  organizationId: string;
  /** The calendar year of `entryDate`. */
  fiscalYear: number;
  /** Gap-free per profile and fiscal year. */
  number: number;
  entryDate: string;
  kind: EntryKind;
  /** The record behind it; a reversal keeps its original's. */
  sourceType: string | null;
  sourceId: string | null;
  /** The record's own version when it posted, when it has one. */
  sourceVersion: number | null;
  /** `<type>:<id>:<n>`, the record's nth posting. */
  sourceKey: string | null;
  /** What the rule proposed (engine.ts `fingerprintOf`): the same proposal posts nothing. */
  fingerprint: string | null;
  reversalOfId: string | null;
  /** The issued document that backs the entry, when there is one. */
  documentRef: string | null;
  memo: string | null;
  actorType: GlActorType;
  actorId: string | null;
  partnerEventId: string | null;
  postedAt: Date;
  lines: GlLine[];
}

/** An entry to insert: the store gives it its number under the counter's lock. */
export type GlEntryDraft = Omit<GlEntry, 'number' | 'fiscalYear'>;

/** An entry as read back: with the reversal that undid it, if any. */
export interface GlEntryView extends GlEntry {
  reversedById: string | null;
  /** MUT-1286: the files linked to a hand-written entry. */
  attachmentIds: string[];
}

export interface EntryCursor {
  entryDate: string;
  number: number;
}
export interface EntryFilter {
  from?: string | undefined;
  to?: string | undefined;
  accountId?: string | undefined;
  sourceType?: SourceType | undefined;
  kind?: EntryKind | undefined;
}
export interface EntryPaging {
  limit: number;
  cursor: EntryCursor | null;
  oldestFirst?: boolean;
}
export interface EntryPage {
  /** By date then number, newest first unless asked otherwise. */
  items: GlEntryView[];
  nextCursor: EntryCursor | null;
}

/**
 * Where a line posts, in the books' own terms: a system account, whatever the mapping says today, or an account already chosen (a partner event, MUT-1290).
 * MUT-2531: or an account of the books' template that has no system role, by its code; `otherwise` when these books don't have it.
 */
export type AccountChoice = { accountId: string } | { role: SystemRole } | { code: string; otherwise: SystemRole } | { map: MappingKind; key: string; paymentAccountKind?: 'CARD' | 'BANK' };

export interface ProposedLine {
  to: AccountChoice;
  side: 'DEBIT' | 'CREDIT';
  /** Original currency; a line of 0 is dropped. */
  amountMinor: bigint;
  currency: string;
  /** Its value in the home currency, when another record already fixed it; else converted at the entry's rate. */
  homeMinor?: bigint | undefined;
  dimensions?: LineDimensions | undefined;
  /** The line only says what the money settles, so it may change after the entry's month closed (posted as an adjustment). */
  settles?: boolean | undefined;
}

export interface Proposal {
  entryDate: string;
  lines: ProposedLine[];
  /** Where a home-currency difference goes: rounding, or a realised exchange difference. */
  gap: Extract<SystemRole, 'ROUNDING' | 'FX_DIFFERENCE'>;
  documentRef?: string | null | undefined;
  /** A rate already fixed for this money: an issued document's own, or that of the record it undoes. It wins over the published one. */
  fixedRate?: { rate: string; date: string | null; source: 'document' | 'record' } | null | undefined;
  sourceVersion?: number | null | undefined;
}

export interface RuleContext {
  homeCurrency: string;
  /** The books' template: the dealer type they opened as. */
  template: string;
  /** The record's live entry (posted, not reversed). */
  live: GlEntry | null;
  /** The live entry of a record named by `needs`. */
  entryOf(ref: SourceRef): GlEntry | null;
}

/** One source type's posting rule: pure over the record's snapshot. Null: the record posts nothing now. */
export interface SourceRule<S> {
  propose(snapshot: S, context: RuleContext): Proposal | null;
  /** Records whose live entries the lines read. */
  needs?(snapshot: S): SourceRef[];
}

/** Loads records for the rules, inside the write's own transaction. */
export interface SourceReader {
  /** MUT-1284: every record of the profile that could post, for books check's dry run. */
  refs?(organizationId: string): Promise<DatedRef[]>;
  /** Null: the record is gone. */
  load(organizationId: string, ref: SourceRef): Promise<unknown>;
  /** Records whose lines read this one's entry: they sync again when it changes. */
  dependents(organizationId: string, ref: SourceRef): Promise<SourceRef[]>;
}

export type RuleBook = Partial<Record<SourceType, SourceRule<never>>>;
export interface Posting {
  rules: RuleBook;
  reader: SourceReader;
}

/** One entry a sync wrote: what the server event may say. */
export interface PostedEntry {
  id: string;
  kind: EntryKind;
  sourceType: SourceType;
}
