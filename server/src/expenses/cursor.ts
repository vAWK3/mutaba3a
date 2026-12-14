import { isIsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { ExpenseCursor, SupplierCursor } from '../repositories/ports.js';

/**
 * Keyset cursor for the expense ledger, newest first by (occurredOn, id) —
 * the same opaque base64url envelope as `pagination.ts`, with a date instead
 * of an instant, so a cursor from another collection is refused, not misread.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeExpenseCursor(cursor: ExpenseCursor): string {
  return Buffer.from(JSON.stringify({ d: cursor.occurredOn, id: cursor.id }), 'utf8').toString('base64url');
}

export function decodeExpenseCursor(encoded: string): ExpenseCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { d, id } = (parsed && typeof parsed === 'object' ? parsed : {}) as { d?: unknown; id?: unknown };
  if (typeof d !== 'string' || !isIsoDate(d) || typeof id !== 'string' || !UUID_RE.test(id)) throw invalidCursor();
  return { occurredOn: d, id };
}

function invalidCursor(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
}

/**
 * MUT-1990: the Suppliers list's keyset, newest last expense date first then vendor id. Its own envelope keys (`l`, `v`),
 * so an expenses cursor is refused here, not misread.
 */
export function encodeSupplierCursor(cursor: SupplierCursor): string {
  return Buffer.from(JSON.stringify({ l: cursor.lastOccurredOn, v: cursor.vendorId }), 'utf8').toString('base64url');
}

export function decodeSupplierCursor(encoded: string): SupplierCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { l, v } = (parsed && typeof parsed === 'object' ? parsed : {}) as { l?: unknown; v?: unknown };
  if (typeof l !== 'string' || !isIsoDate(l) || typeof v !== 'string' || !UUID_RE.test(v)) throw invalidCursor();
  return { lastOccurredOn: l, vendorId: v };
}
