import { ApiError } from './errors.js';
import type { EntryCursor } from './general-ledger/journal.js';
import type { PageCursor } from './repositories/ports.js';
import { cursorRow, type IssuedSort } from './issuing/list-filter.js';

/**
 * Keyset pagination over (createdAt, id) — contract §1 "Pagination".
 *
 * The cursor is opaque to clients: base64url of a tiny JSON envelope. It is
 * not signed because it carries nothing a caller could not already see, and
 * every list query is organization-scoped by the key, so a borrowed cursor
 * cannot reach another organization's rows.
 */
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export type { PageCursor };

export function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt.getTime(), id: cursor.id }), 'utf8').toString('base64url');
}

export function decodeCursor(encoded: string): PageCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!parsed || typeof parsed !== 'object') throw invalidCursor();
  const { t, id } = parsed as { t?: unknown; id?: unknown };
  if (typeof t !== 'number' || !Number.isFinite(t) || typeof id !== 'string' || !UUID_RE.test(id)) throw invalidCursor();
  // A finite number can still be outside a Date's range; the store would throw on it as a 500.
  const createdAt = new Date(t);
  if (Number.isNaN(createdAt.getTime())) throw invalidCursor();
  return { createdAt, id };
}

export function parseLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ApiError('VALIDATION_FAILED', `limit must be an integer between 1 and ${MAX_LIMIT}`, { field: 'limit' });
  }
  return value;
}

/** Keyset comparison shared by the in-memory store (Postgres does it in SQL). */
export function isAfterCursor(row: PageCursor, cursor: PageCursor): boolean {
  const dt = row.createdAt.getTime() - cursor.createdAt.getTime();
  if (dt !== 0) return dt > 0;
  return row.id > cursor.id;
}

export function compareByCreatedAtThenId(a: PageCursor, b: PageCursor): number {
  const dt = a.createdAt.getTime() - b.createdAt.getTime();
  if (dt !== 0) return dt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalidCursor(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
}

/**
 * MUT-1635: the issued-documents list's cursor carries the sort it continues (and that sort's key), so a cursor minted
 * under one sort is refused under another instead of skipping or repeating rows.
 */
export function encodeSortedCursor(sort: IssuedSort, cursor: PageCursor): string {
  return Buffer.from(JSON.stringify({ s: sort, t: cursor.createdAt.getTime(), id: cursor.id, k: cursor.key ?? null }), 'utf8').toString('base64url');
}

export function decodeSortedCursor(encoded: string, sort: IssuedSort): PageCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!parsed || typeof parsed !== 'object') throw invalidCursor();
  const { s, t, id, k } = parsed as { s?: unknown; t?: unknown; id?: unknown; k?: unknown };
  if (s !== sort || typeof t !== 'number' || !Number.isFinite(t) || typeof id !== 'string' || !UUID_RE.test(id) || typeof k !== 'string') throw invalidCursor();
  const createdAt = new Date(t);
  const cursor: PageCursor = { createdAt, id, key: k };
  if (Number.isNaN(createdAt.getTime()) || !cursorRow(sort, cursor)) throw invalidCursor();
  return cursor;
}

/** MUT-1281: the general ledger's journal pages by entry date, then number. */
export function encodeEntryCursor(cursor: EntryCursor): string {
  return `${cursor.entryDate}.${cursor.number}`;
}

export function decodeEntryCursor(encoded: string): EntryCursor {
  const match = /^(\d{4}-\d{2}-\d{2})\.([1-9]\d{0,8})$/.exec(encoded);
  if (!match) throw invalidCursor();
  return { entryDate: match[1]!, number: Number(match[2]) };
}
