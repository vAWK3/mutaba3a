import { ApiError } from '../errors.js';
import type { ReviewCursor } from './types.js';

/** Opaque keyset cursor of the To review list: the last row's (arrivedAt, id), base64url, its own keys so another list's is refused. */
export function encodeReviewCursor(cursor: ReviewCursor): string {
  return Buffer.from(JSON.stringify({ r: cursor.arrivedAt.toISOString(), i: cursor.id }), 'utf8').toString('base64url');
}

export function decodeReviewCursor(encoded: string): ReviewCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { r, i } = (parsed && typeof parsed === 'object' ? parsed : {}) as { r?: unknown; i?: unknown };
  if (typeof r !== 'string' || typeof i !== 'string' || !/^[a-z]+:[0-9a-f-]{36}$/i.test(i)) throw invalidCursor();
  const arrivedAt = new Date(r);
  if (Number.isNaN(arrivedAt.getTime())) throw invalidCursor();
  return { arrivedAt, id: i };
}

function invalidCursor(): ApiError {
  return new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
}

const UUID_MAX = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const UUID_MIN = '00000000-0000-0000-0000-000000000000';

/**
 * The cursor to hand one source's own store so it answers exactly the items after `cursor` in the merged order
 * (arrivedAt desc, then the full id desc). Sources order by (createdAt desc, uuid desc); at the cursor's own instant a
 * source with a greater prefix than the cursor's has everything before it (take every uuid), a smaller one nothing (take
 * none), the cursor's own source continues after its uuid. This is what makes interleaved sources page without a gap or
 * a repeat.
 */
export function sourceCursorOf(cursor: ReviewCursor | null, prefix: string): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  const at = cursor.id.indexOf(':');
  const cursorPrefix = cursor.id.slice(0, at);
  const uuid = cursor.id.slice(at + 1);
  if (prefix === cursorPrefix) return { createdAt: cursor.arrivedAt, id: uuid };
  return { createdAt: cursor.arrivedAt, id: prefix < cursorPrefix ? UUID_MAX : UUID_MIN };
}

/** Whether `item` is strictly after `cursor` in the merged order: for sources that cannot page by a cursor themselves. */
export function isAfter(cursor: ReviewCursor | null, arrivedAt: Date, id: string): boolean {
  if (!cursor) return true;
  const a = arrivedAt.getTime();
  const c = cursor.arrivedAt.getTime();
  return a < c || (a === c && id < cursor.id);
}

/** The merged order's comparison: newest first, then the full id descending. */
export function newestFirst(a: { arrivedAt: string; id: string }, b: { arrivedAt: string; id: string }): number {
  if (a.arrivedAt !== b.arrivedAt) return a.arrivedAt < b.arrivedAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
