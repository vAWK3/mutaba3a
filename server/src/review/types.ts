import type { DayTotalOfPaper, KnownDocType } from '../income-invoices/fields.js';
import type { LedgerStore, MembershipRole, Organization } from '../repositories/ports.js';
import type { FirmRole } from '../auth/firm-roles.js';
import type { Scope } from '../auth/scopes.js';

/**
 * MUT-1489 (epic MUT-1402, MUT-1444 plan decisions 1-4): To review is one READ MODEL over every intake source, never a
 * new waiting table. Each source keeps its own record, write routes and review screen; an adapter lists its waiting
 * records as `ReviewItem`s and counts them, and `merge.ts` interleaves them newest first.
 */

export const REVIEW_DIRECTIONS = ['IN', 'OUT', 'UNKNOWN'] as const;
export type ReviewDirection = (typeof REVIEW_DIRECTIONS)[number];

export const REVIEW_KINDS = ['RECEIPT', 'BILL', 'TAX_INVOICE', 'CREDIT_NOTE', 'INVOICE_COPY', 'CHEQUE', 'STATEMENT', 'BATCH', 'ENTRY', 'UNKNOWN'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const REVIEW_SOURCES = ['SCAN', 'UPLOAD', 'EMAIL', 'SHARE', 'POS', 'STATEMENT', 'CLAUDE', 'CAPTURE'] as const;
export type ReviewSourceKind = (typeof REVIEW_SOURCES)[number];

/**
 * What a row still lacks, in the order the row shows it (the first is its one chip). NUMBER is an invoice copy's document
 * number (an approval needs it); the plan's list had no code for it.
 */
export const REVIEW_MISSING = ['DIRECTION', 'PROFILE', 'AMOUNT', 'DATE', 'NUMBER', 'PARTY', 'PAID_HOW'] as const;
export type ReviewMissing = (typeof REVIEW_MISSING)[number];

export type ReviewReadState = 'READING' | 'READ' | 'FAILED';

/** Which existing review a client opens for the row. */
export type ReviewOpens = { kind: 'RECEIPT' | 'INVOICE_COPY' | 'STATEMENT' | 'INBOX_ENTRY' | 'EXPENSE'; id: string };

export interface ReviewItem {
  /** `<adapter>:<uuid>`: the adapter's prefix, then the record's id. */
  id: string;
  source: ReviewSourceKind;
  kind: ReviewKind;
  direction: ReviewDirection;
  /** Null for a person-level item (an unsorted entry): it shows in every profile the person can file in. */
  profileId: string | null;
  /** What was read, each part nullable. Money keeps its currency (ADR-004): minor units as a decimal string. */
  read: { party: string | null; amountMinor: string | null; currency: string | null; date: string | null };
  readState: ReviewReadState;
  missing: ReviewMissing[];
  /**
   * MUT-1363: the person's other profile that holds the same file (a receipt row, matched by its content hash; oldest first
   * when several). Name only, and only for a profile the caller owns. Null when the hash is not stored yet, no sibling
   * matches, or the row is not a receipt.
   */
  alsoIn: { profileId: string; profileName: string } | null;
  /** A statement's or a batch's row count. */
  rows: number | null;
  /** A statement read's last day (UTC date); null for the rest. */
  expiresOn: string | null;
  arrivedAt: string;
  opens: ReviewOpens;
  /** MUT-1421: what the reader or the person said the document is (a receipt only); null = not read: the row shows no kind chip. */
  documentKind: 'RECEIPT' | 'BILL' | 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'CARD_SLIP' | 'CREDIT_NOTE' | 'DELIVERY_NOTE' | 'ORDER' | 'OTHER' | null;
  /** MUT-1826: a credit note applied in part and waiting in To review: what is left on its credit (minor units, ADR-004). Absent for every other row. */
  creditLeft?: { amountMinor: string; currency: string } | null;
  /** MUT-2793: an invoice copy's type and number as read or corrected. Absent for every other row. */
  paper?: { docType: KnownDocType | null; number: string | null };
  /** MUT-2793: a walk-in receipt's day row (GET /v1/review only). Absent for every other row. */
  dayTotal?: DayTotalOfPaper;
  /** MUT-2090: a statement's linked card or bank account (kind, name, last four digits), null while none is linked. Absent for every other row. */
  account?: { kind: 'CARD' | 'BANK'; label: string | null; tail: string } | null;
  /** MUT-2236: an agent's waiting expense's category (null = none). Absent for every other row. */
  categoryId?: string | null;
  /** The record's own version, for If-Match on route and confirm. */
  version: number;
}

export interface ReviewCounts {
  total: number;
  /** Items whose direction is unknown (they carry DIRECTION in `missing`). */
  unknownDirection: number;
  byDirection: { IN: number; OUT: number };
  /** MUT-2236: of `total`, the expenses an agent added that wait for the caller (Home's «مصاريف من Claude» line). Absent = 0. */
  fromAgent?: number;
  /**
   * MUT-1391: the caller's waiting agent reviews that touch this profile (Home's «From Claude · n rows to review»): the newest
   * one's id and time, how many there are (each one of `total`) and their lines together. Absent: none.
   */
  fromClaude?: { reviewId: string; reviews: number; rows: number; sentAt: string };
}

/** Who asks, and for which profile: everything an adapter's gate and query need, resolved once per request. */
export interface ReviewScope {
  store: LedgerStore;
  organization: Organization;
  userId: string;
  membershipRole: MembershipRole | null;
  firmRole: FirmRole | null;
  scopes: readonly Scope[];
  now: Date;
  /** The invoice inbox's door for this deployment and person (resolved by the route; 'off' hides invoice copies). */
  invoiceInboxOpen: boolean;
  /** Statements are read on this deployment (BANK_STATEMENTS). */
  statementsOpen: boolean;
  /** The receipts library is on (RECEIPTS_LIBRARY): receipts wait To review in it. */
  receiptsOpen: boolean;
  /** MUT-1391 (AGENT_REVIEWS): what the caller's agent sent at once waits here; never on a delegated call. */
  agentReviewsOpen?: boolean;
}

/** Where a page starts: strictly after this (arrivedAt, id) in the merged order (arrivedAt desc, id desc). */
export interface ReviewCursor {
  arrivedAt: Date;
  /** The full item id, `<adapter>:<uuid>`. */
  id: string;
}

export interface ReviewFilter {
  direction?: ReviewDirection;
  kind?: ReviewKind;
}

/**
 * The adapter interface (MUT-1444 decision 1). A new intake source (MUT-1483 cheques) adds one
 * file under `sources/` and registers it in `sources/index.ts`; nothing else changes.
 *
 * Contract: `list` answers the source's items strictly after `cursor`, newest first by (arrivedAt, id), at most `limit`,
 * already narrowed by `filter`; `count` is one indexed count per source, narrowed by nothing. `available` is the source's
 * own gate (flag, profile kind, role): a closed source lists and counts nothing, never an error.
 */
export interface ReviewSource {
  /** The id prefix of this source's items. */
  readonly prefix: string;
  available(scope: ReviewScope): boolean;
  list(scope: ReviewScope, cursor: ReviewCursor | null, limit: number, filter: ReviewFilter): Promise<ReviewItem[]>;
  count(scope: ReviewScope): Promise<ReviewCounts>;
}

export const NO_COUNTS: ReviewCounts = { total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } };


/** Whether a row passes the list's `direction` and `kind` filters. `UNKNOWN` means the row's direction is the thing it lacks. */
export function passesFilter(item: Pick<ReviewItem, 'direction' | 'kind' | 'missing'>, filter: ReviewFilter): boolean {
  if (filter.kind && item.kind !== filter.kind) return false;
  if (!filter.direction) return true;
  return filter.direction === 'UNKNOWN' ? item.missing.includes('DIRECTION') : item.direction === filter.direction;
}
