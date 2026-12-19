import { ApiError } from '../errors.js';
import type { LedgerStore, Organization, PeriodEstimate } from '../repositories/ports.js';
import type { Lang } from './columns.js';
import { periodLabel, type PeriodRange } from './range.js';
import { boundsOf, issuedBoundsOf } from './rows.js';
import { planSelection, selectionRows, receiptNotFound, type SelectionRequest, type SelectionScope } from './selection.js';
import { mintTicket, SELECTION_MAX_FILES, SELECTION_TYPE, type DownloadKind, type DownloadType, type TicketClaims } from './ticket.js';

/**
 * MUT-314 (ADR-248): download a period of one profile as an Excel report, a receipts zip or (MUT-1170) a documents zip. The module's only door
 * (an eslint rule refuses deep imports): the routes mint a ticket here, and the stream route verifies it, checks access
 * again, collects the rows and writes one of the two files.
 */
export { downloadUnavailable, recheckAccess, type RecheckContext } from './access.js';
export { monthRange, resolveAsOf, PERIOD_MAX_MONTHS, type PeriodRange } from './range.js';
export { collectIssued, collectRows, issuedSelectionLines, type IssuedLine, type PeriodRows } from './rows.js';
export { buildReport, XLSX_MIME } from './report.js';
// MUT-2211: the writers and column types a list export builds its files with.
export { csvDocument, guardFormula, type CsvCell } from './csv.js';
export type { Column, Lang } from './columns.js';
export { moneyCell, writeXlsx, type Cell } from './xlsx.js';
export { documentsZip, issuedSelectionZip, receiptsZip, selectionZip, ZIP_MIME, RECEIPT_IDLE_MS, type IssuedPdfFile, type SelectionFile } from './receipts-zip.js';
export { planSelection, receiptNotFound, selectionFilename, selectionIndexCells, selectionIndexHeaders, selectionPaths, selectionRows, slugOf, type SelectionPlan, type SelectionRequest, type SelectionScope } from './selection.js';
export { mintTicket } from './ticket.js';
export { DOWNLOAD_TYPES, ISSUED_SELECTION_TYPE, SELECTION_MAX_FILES, SELECTION_TYPE, TICKET_TTL_MS, VAT_DETAILED_TYPE, verifyTicket, type SelectionFilterClaim, type DownloadKind, type DownloadType, type TicketClaims, type VerifiedTicket } from './ticket.js';
export { type CollectOptions } from './rows.js';
export { refusalFragment, safeReturnTo } from './return-to.js';

/** PERIOD_PACK_MAX_ROWS's default: expense and income rows one report may hold (D13). */
export const PERIOD_PACK_MAX_ROWS_DEFAULT = 20_000;
/** PERIOD_PACK_MAX_RECEIPT_BYTES's default: 500 MiB of receipts in one zip (D13). */
export const PERIOD_PACK_MAX_RECEIPT_BYTES_DEFAULT = 500 * 1024 * 1024;
/** PERIOD_PACK_CONCURRENCY's default: streams one instance serves at once (D13). */
export const PERIOD_PACK_CONCURRENCY_DEFAULT = 3;
/**
 * Mints per subject (a person, or a link's viewer) per hour, and how long a client waits when the instance is full.
 * MUT-1170: issued documents one documents zip may hold (each without a kept original costs a signature and a time-stamp).
 */
export const PERIOD_DOWNLOAD_POLICY = { mintsPerSubjectPerHour: 30, busyRetryAfterSeconds: 15, maxIssuedDocuments: 500 } as const;

export interface DownloadLimits {
  maxRows: number;
  maxReceiptBytes: number;
  /** MUT-1170: PERIOD_DOWNLOAD_POLICY.maxIssuedDocuments unless a test sets it. */
  maxIssuedDocuments?: number;
}

/** MUT-1170: the estimate, with the issued documents a documents zip would hold (0 when the caller can't read them). */
export type DownloadEstimate = PeriodEstimate & { issued: number };

export interface MintInput {
  pepper: string;
  type: DownloadType;
  kind: DownloadKind;
  organization: Organization;
  /** The user id, or the link viewer's id. */
  sub: string;
  /** The minting session's id (member, accountant); null for a link or a delegated mint. */
  sid: string | null;
  /** MUT-593: the minting delegated grant's id, when Malafat acts as the person; else null. */
  gid?: string | null;
  range: PeriodRange;
  asOf: Date;
  lang: Lang;
  now: Date;
  limits: DownloadLimits;
  /**
   * MUT-1170: whether the minter may read the profile's issued documents (issuing on for the profile, a session that is
   * not Malafat's, the issuing:read scope). Counted in the estimate whatever the type; carried in a documents ticket.
   */
  issuedReadable: boolean;
}

export interface MintedDownload {
  type: DownloadType;
  ticket: string;
  expiresAt: string;
  filename: string;
  estimate: DownloadEstimate;
}

/** The estimate, the cap for this type checked up front (422 PERIOD_TOO_LARGE), then a ticket. */
export async function mintDownload(store: LedgerStore, input: MintInput): Promise<MintedDownload> {
  const issuedDays = issuedBoundsOf(input.range);
  const [counted, issued] = await Promise.all([
    store.periodPack.estimate(input.organization.id, boundsOf(input.range), input.asOf),
    input.issuedReadable ? store.issuing.countInRange(input.organization.id, issuedDays.from, issuedDays.to, input.asOf) : Promise.resolve(0),
  ]);
  const estimate: DownloadEstimate = { ...counted, issued };
  // Review (MUT-314): the row cap holds for every download, over the rows each one collects (the zips: expenses).
  const rows = input.type === 'report' ? estimate.expenses + estimate.income : estimate.expenses;
  const maxIssued = input.limits.maxIssuedDocuments ?? PERIOD_DOWNLOAD_POLICY.maxIssuedDocuments;
  const zip = input.type !== 'report';
  const [size, limit, too]: [number, number, string] =
    rows > input.limits.maxRows
      ? [rows, input.limits.maxRows, `This period has more than ${input.limits.maxRows} rows; pick a shorter period`]
      : zip && estimate.receiptBytes > input.limits.maxReceiptBytes
        ? [estimate.receiptBytes, input.limits.maxReceiptBytes, 'This period’s receipts are too large for one download; pick a shorter period']
        : input.type === 'documents' && issued > maxIssued
          ? [issued, maxIssued, `This period has more than ${maxIssued} issued documents; pick a shorter period`]
          : [0, Infinity, ''];
  if (size > limit) {
    throw new ApiError('VALIDATION_FAILED', too, {
      reason: 'PERIOD_TOO_LARGE',
      type: input.type,
      limit,
      estimate: size,
    });
  }
  const claims: TicketClaims = {
    type: input.type,
    kind: input.kind,
    org: input.organization.id,
    sub: input.sub,
    from: input.range.from,
    to: input.range.to,
    asOf: input.asOf.toISOString(),
    lang: input.lang,
    sid: input.sid,
    gid: input.gid ?? null,
    ...(input.type === 'documents' && { iss: input.issuedReadable }),
  };
  const { ticket, expiresAt } = mintTicket(input.pepper, claims, input.now);
  return { type: input.type, ticket, expiresAt: expiresAt.toISOString(), filename: downloadFilename(input.type, input.organization.name, input.range), estimate };
}

export interface MintSelectionInput {
  pepper: string;
  request: SelectionRequest;
  kind: DownloadKind;
  organization: Organization;
  sub: string;
  sid: string | null;
  gid: string | null;
  lang: Lang;
  now: Date;
  /** The profile's day, the ticket's `to`. */
  today: string;
  scanning: boolean;
  limits: DownloadLimits;
  scope?: SelectionScope;
}

export interface MintedSelection {
  ticket: string;
  expiresAt: string;
  /** Files the zip will hold. */
  count: number;
  /** Matching receipts left out: not scanned clean yet. */
  skipped: number;
  bytes: number;
}

/**
 * MUT-1336: a ticket for a selection of the receipts library. The rows are read once, and the caps (files, bytes) and
 * the ids are checked before any file is touched: an id the profile doesn't have is 404 RECEIPT_NOT_FOUND, over a cap 422
 * SELECTION_TOO_LARGE, nothing downloadable 422 NOTHING_TO_DOWNLOAD.
 */
export async function mintSelection(store: LedgerStore, input: MintSelectionInput): Promise<MintedSelection> {
  const { rows, matching } = await selectionRows(store, input.organization.id, input.request, input.scope);
  if (input.request.ids && rows.length < input.request.ids.length) throw receiptNotFound();
  const plan = planSelection(rows, matching, input.scanning, { maxFiles: SELECTION_MAX_FILES, maxBytes: input.limits.maxReceiptBytes });
  const claims: TicketClaims = {
    type: SELECTION_TYPE,
    kind: input.kind,
    org: input.organization.id,
    sub: input.sub,
    from: null,
    to: input.today,
    asOf: input.now.toISOString(),
    lang: input.lang,
    sid: input.sid,
    gid: input.gid,
    ...(input.request.ids ? { ids: [...input.request.ids] } : {}),
    ...(input.request.filter ? { filter: input.request.filter } : {}),
  };
  const { ticket, expiresAt } = mintTicket(input.pepper, claims, input.now);
  return { ticket, expiresAt: expiresAt.toISOString(), count: plan.files.length, skipped: plan.skipped, bytes: plan.bytes };
}

/** The profile's name as a file-name part: letters and digits of any script, the rest folded to dashes. */
export function profileSlug(name: string): string {
  const slug = name
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'profile';
}

/** D24: `mutaba3a-<profile>-<YYYY-MM>[_<YYYY-MM>].xlsx`, and the zips with a `-receipts` (MUT-1170: `-documents`) suffix. */
export function downloadFilename(type: DownloadType, profileName: string, range: PeriodRange): string {
  const base = `mutaba3a-${profileSlug(profileName)}-${periodLabel(range)}`;
  return type === 'report' ? `${base}.xlsx` : `${base}-${type}.zip`;
}

/** `attachment` with an ASCII fallback name and the UTF-8 one (RFC 6266 / 5987). */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '').replace(/--+/g, '-') || 'download';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** A per-instance count of streams in flight; a full instance answers 429 rather than queueing (D13). */
export class StreamSlots {
  private used = 0;
  constructor(private readonly size: number) {}
  tryAcquire(): (() => void) | null {
    if (this.used >= this.size) return null;
    this.used += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.used -= 1;
    };
  }
}

/**
 * Review (MUT-314): a ticket streams once. Its nonce is kept on this instance until the ticket expires (at most 120 s),
 * so a replayed form post or a leaked ticket is the uniform 404. Per instance: the API runs on one (TD-017); with more,
 * a ticket could stream once per instance within its 120 s, still bound to its live session or viewer.
 */
export class UsedTickets {
  private readonly used = new Map<string, number>();
  /** True the first time a nonce is seen before its expiry; false after. */
  claim(nonce: string, exp: number, now: Date): boolean {
    for (const [n, until] of this.used) if (until <= now.getTime()) this.used.delete(n);
    if (this.used.has(nonce)) return false;
    this.used.set(nonce, exp);
    return true;
  }
}
