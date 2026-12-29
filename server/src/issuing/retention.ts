import type { IsoDate } from '../dates.js';
import { CORE_RETENTION_YEARS, packFor } from '../jurisdictions/index.js';
import type { IssuingRetentionEventRecord, JsonObject } from '../repositories/ports.js';

/**
 * MUT-644 (ADR-277 D1, amended 2026-11-25 by Basel, MUT-644 comment 13504): how long a closed profile's issued
 * documents are kept. Pure; the sweep (accounts/issuing-retention-sweep.ts), the operator's listing and archive, and
 * both stores use it.
 *
 * Each document is kept 7 full tax years after the end of the year of its own date (`documentDate`; a cancelled payment
 * request from its cancellation's Israel date when that is later; MUT-1450 replaced the earlier 7 years from the day),
 * then deleted on its own: through 31 December of year + 7, gone from 1 January (`retainedUntil`). The profile's own rows (business details, logos, counters) go with its last document.
 *
 * "Today" is the UTC day: UTC midnight is already 02:00 or 03:00 in Israel, so nothing is ever deleted before its day
 * there.
 */
/**
 * MUT-2639 (ADR-785): every document is kept seven years, whatever its country: the core's own figure, which Israel's
 * equals (`retention.test.ts` holds every pack to it). A layer that asks for another figure needs a sweep by country.
 */
export const ISSUING_RETENTION_YEARS = CORE_RETENTION_YEARS;

/**
 * The 7-tax-year keep notice in the archive's README (D6 as amended; version 2 since MUT-1450, archives that told the owner 7 years from the date no longer hand over). An erasure may shorten the 7 years only after an
 * archive carrying it was exported; the export's log entry records this version. Bump it when the notice's wording
 * changes in substance.
 */
export const ARCHIVE_KEEP_NOTICE_VERSION = 2;

function partsOf(date: IsoDate): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

/**
 * The first day a document dated `date` (its retention date) may be deleted. MUT-1450 (bookkeeping directives, Basel
 * 2026-12-08): every document is kept for 7 full tax years after the end of the year it was issued, so a 2026 document is
 * kept through 2033-12-31 and goes from 2034-01-01, whatever its day in the year.
 */
export function retainedUntil(date: IsoDate): IsoDate {
  const [y] = partsOf(date);
  return `${String(y + ISSUING_RETENTION_YEARS + 1).padStart(4, '0')}-01-01`;
}

/**
 * A document whose retention date is before this day is due now: the first day of the year `ISSUING_RETENTION_YEARS`
 * before today's UTC year, so documents of all earlier years have had their 7 full years, exactly when `retainedUntil`
 * has been reached.
 */
export function sweepCutoff(now: Date): IsoDate {
  return `${String(now.getUTCFullYear() - ISSUING_RETENTION_YEARS).padStart(4, '0')}-01-01`;
}

/** Only a payment request is ever cancelled, and only Israel's rules issue one, so a cancellation is dated in its zone. */
export const CANCELLATION_ZONE = packFor('IL').timezone;
const ISRAEL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: CANCELLATION_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** A cancellation's date, as the business saw it (its documents are dated in Israel). */
export function israelDateOf(at: Date): IsoDate {
  return ISRAEL_DAY.format(at);
}

/** The date a document's 7 tax years count from: its own date, or its cancellation's Israel date when that is later. */
export function retentionDateOf(documentDate: IsoDate, cancelledAt: Date | null): IsoDate {
  if (!cancelledAt) return documentDate;
  const cancelled = israelDateOf(cancelledAt);
  return cancelled > documentDate ? cancelled : documentDate;
}

/** What a SWEPT event records (D5): counts and dates, never a name or an address. Both stores write the same. */
export function retentionSweepMetadata(swept: { documents: number; cancellations: number; oldest: IsoDate | null; newest: IsoDate | null }, rows: number, remaining: number, profileRows: boolean): JsonObject {
  return { documents: swept.documents, cancellations: swept.cancellations, rows, remaining, oldestDocumentDate: swept.oldest, newestDocumentDate: swept.newest, profileRows };
}

/**
 * Whether this retention-log entry hands the former owner their archive, so that an erasure may shorten the 7 years
 * (D7): an exported archive that carried the keep notice, logged no later than the erasure.
 */
export function handsOverArchive(event: Pick<IssuingRetentionEventRecord, 'action' | 'metadata' | 'createdAt'>, at: Date): boolean {
  const version = event.metadata.noticeVersion;
  return event.action === 'ARCHIVE_EXPORTED' && typeof version === 'number' && version >= ARCHIVE_KEEP_NOTICE_VERSION && event.createdAt.getTime() <= at.getTime();
}
