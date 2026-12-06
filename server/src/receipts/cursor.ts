import { ApiError } from '../errors.js';
import type { ReceiptCursor, ReceiptSort } from '../repositories/ports.js';

/**
 * Keyset cursor for the receipts library (MUT-255), newest upload first by (createdAt, id) — the same opaque
 * base64url envelope as the expense cursor, with an instant, so a cursor from another collection is refused, not
 * misread. MUT-1335: under an invoice-date order it also carries the order (`s`) and the last row's invoice date
 * (`k`, null when it had none); a cursor from another order is refused. A cursor issued before MUT-1335 has neither
 * and still reads as the upload order.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS: readonly ReceiptSort[] = ['invoice_desc', 'invoice_asc'];

export function encodeReceiptCursor(cursor: ReceiptCursor): string {
  const body = { t: cursor.createdAt.toISOString(), id: cursor.id, ...(cursor.sort ? { s: cursor.sort, k: cursor.invoiceOn ?? null } : {}) };
  return Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
}

/** `sort` is the request's order (absent = upload order); a cursor issued under another one is refused. */
export function decodeReceiptCursor(encoded: string, sort?: ReceiptSort): ReceiptCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { t, id, s, k } = (parsed && typeof parsed === 'object' ? parsed : {}) as { t?: unknown; id?: unknown; s?: unknown; k?: unknown };
  const createdAt = typeof t === 'string' ? new Date(t) : null;
  if (!createdAt || Number.isNaN(createdAt.getTime()) || typeof id !== 'string' || !UUID_RE.test(id)) throw invalidCursor();
  if (s === undefined) {
    if (sort) throw otherOrder();
    return { createdAt, id };
  }
  if (typeof s !== 'string' || !SORTS.includes(s as ReceiptSort) || !(k === null || (typeof k === 'string' && DAY_RE.test(k)))) throw invalidCursor();
  if (s !== sort) throw otherOrder();
  return { createdAt, id, sort: s as ReceiptSort, invoiceOn: k as string | null };
}

function invalidCursor(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
}

function otherOrder(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor belongs to another sort; start again without it', { field: 'cursor', reason: 'CURSOR_SORT_MISMATCH' });
}
