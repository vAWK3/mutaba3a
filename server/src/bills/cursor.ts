import { isIsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { BillCursor, BillPaymentCursor } from '../repositories/ports.js';

/**
 * MUT-308: keyset cursors for the bill list (soonest due first) and the payment list (newest paid first). The same
 * opaque base64url envelope as the expense cursor, each tagged so one list's cursor is refused by the other.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encode(kind: 'b' | 'p', date: string, id: string): string {
  return Buffer.from(JSON.stringify({ k: kind, d: date, id }), 'utf8').toString('base64url');
}

function decode(kind: 'b' | 'p', encoded: string): { d: string; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { k, d, id } = (parsed && typeof parsed === 'object' ? parsed : {}) as { k?: unknown; d?: unknown; id?: unknown };
  if (k !== kind || typeof d !== 'string' || !isIsoDate(d) || typeof id !== 'string' || !UUID_RE.test(id)) throw invalidCursor();
  return { d, id };
}

function invalidCursor(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
}

export const encodeBillCursor = (c: BillCursor): string => encode('b', c.dueDate, c.id);
export const decodeBillCursor = (s: string): BillCursor => {
  const { d, id } = decode('b', s);
  return { dueDate: d, id };
};
export const encodeBillPaymentCursor = (c: BillPaymentCursor): string => encode('p', c.paidOn, c.id);
export const decodeBillPaymentCursor = (s: string): BillPaymentCursor => {
  const { d, id } = decode('p', s);
  return { paidOn: d, id };
};
