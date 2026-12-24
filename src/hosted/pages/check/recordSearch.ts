/**
 * MUT-2207: the Books check record open in its drawer lives in the page address, `?record=expense:<id>` or
 * `receipt:<id>`, with the finding it was opened from (`&finding=<id>`, for its events and its re-check). Back closes
 * the drawer; a reload opens the same record. MUT-2553: with the sidebar on, `?fix=business&finding=…` is the same for
 * the Business details drawer, so fixing them never leaves the list.
 */
export type RecordKind = 'expense' | 'receipt';

export interface RecordRef {
  of: RecordKind;
  id: string;
}

export interface BooksCheckSearch {
  record?: string;
  fix?: 'business';
  finding?: string;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECORD = /^(expense|receipt):(.+)$/;

/** The route's `validateSearch` part: a malformed record or finding is dropped, never shown as an error. */
export function parseBooksCheckSearch(raw: Record<string, unknown>): BooksCheckSearch {
  const out: BooksCheckSearch = {};
  if (typeof raw.record === 'string' && recordOf(raw.record)) out.record = raw.record;
  if (raw.fix === 'business') out.fix = 'business';
  if ((out.record || out.fix) && typeof raw.finding === 'string' && ID.test(raw.finding)) out.finding = raw.finding;
  return out;
}

export function recordOf(param: string | undefined): RecordRef | null {
  const match = param ? RECORD.exec(param) : null;
  if (!match || !ID.test(match[2]!)) return null;
  return { of: match[1] as RecordKind, id: match[2]! };
}

export function recordParam(ref: RecordRef): string {
  return `${ref.of}:${ref.id}`;
}
