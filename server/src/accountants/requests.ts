import type { AccountantClientRequestRecord, AccountantRequestLimits } from '../repositories/ports.js';

/**
 * MUT-2001 (MUT-1425 R1, ADR-567): the rules both stores share for an accountant's requests to a client. Pure: the stores
 * read the rows under their lock and ask these functions, so memory and Postgres answer alike.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A request stays open 14 days from its send or its last resend (the owner invite's TTL). */
export const ACCOUNTANT_REQUEST_TTL_MS = 14 * DAY_MS;
/** The desk keeps answered, cancelled and expired requests on the Invites list this long. */
export const ACCOUNTANT_REQUEST_HISTORY_MS = 90 * DAY_MS;
/** The note's longest length (characters). */
export const ACCOUNTANT_REQUEST_NOTE_MAX = 500;

/** ADR-567 d3: 30 sends a day per accountant, 5 to one address a week, 7 days after a decline. */
export const ACCOUNTANT_REQUEST_LIMITS: AccountantRequestLimits = { perAccountantPerDay: 30, perAddressPerWeek: 5, coolOffMs: 7 * DAY_MS };
/** One request is resent at most once a day. */
export const ACCOUNTANT_REQUEST_RESEND_GAP_MS = DAY_MS;
/** The window the stores read to apply the limits: the longest of the windows above. */
export const ACCOUNTANT_REQUEST_LIMIT_WINDOW_MS = 7 * DAY_MS;

export type AccountantRequestStatusView = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';

/** Expired is computed on read: a PENDING request past its expiry. */
export function accountantRequestStatusAt(request: Pick<AccountantClientRequestRecord, 'status' | 'expiresAt'>, at: Date): AccountantRequestStatusView {
  if (request.status === 'PENDING' && request.expiresAt <= at) return 'expired';
  return request.status.toLowerCase() as AccountantRequestStatusView;
}

export function isLiveRequest(request: Pick<AccountantClientRequestRecord, 'status' | 'expiresAt'>, at: Date): boolean {
  return accountantRequestStatusAt(request, at) === 'pending';
}

/** The moments a request counted as a send: its creation and its last resend. */
function sendsOf(request: Pick<AccountantClientRequestRecord, 'createdAt' | 'resentAt'>): Date[] {
  return request.resentAt ? [request.createdAt, request.resentAt] : [request.createdAt];
}

/**
 * Seconds until one more send from `accountantUserId` to `targetEmailDigest` is allowed at `at`, or 0 when it is now.
 * `rows` are the accountant's requests the store read for the window (any extra rows are ignored).
 */
export function requestRetryAfterSeconds(rows: readonly AccountantClientRequestRecord[], input: { accountantUserId: string; targetEmailDigest: string; at: Date; limits: AccountantRequestLimits }): number {
  const { accountantUserId, targetEmailDigest, at, limits } = input;
  const mine = rows.filter((r) => r.accountantUserId === accountantUserId);
  const waits: number[] = [];

  const coolOffEnds = mine
    .filter((r) => r.targetEmailDigest === targetEmailDigest && r.status === 'DECLINED' && r.respondedAt)
    .map((r) => r.respondedAt!.getTime() + limits.coolOffMs)
    .filter((end) => end > at.getTime());
  if (coolOffEnds.length > 0) waits.push(Math.max(...coolOffEnds) - at.getTime());

  waits.push(waitFor(mine.flatMap(sendsOf), at, DAY_MS, limits.perAccountantPerDay));
  waits.push(waitFor(mine.filter((r) => r.targetEmailDigest === targetEmailDigest).flatMap(sendsOf), at, 7 * DAY_MS, limits.perAddressPerWeek));

  const wait = Math.max(0, ...waits);
  return wait === 0 ? 0 : Math.ceil(wait / 1000);
}

/** How long until fewer than `max` of `sends` fall in the `windowMs` before `at` (0 when already so). */
function waitFor(sends: readonly Date[], at: Date, windowMs: number, max: number): number {
  const inWindow = sends.map((d) => d.getTime()).filter((t) => t > at.getTime() - windowMs && t <= at.getTime()).sort((a, b) => a - b);
  if (inWindow.length < max) return 0;
  // The oldest send that must leave the window for one more to fit.
  const leaving = inWindow[inWindow.length - max]!;
  return leaving + windowMs - at.getTime();
}

/** Newest first, then id descending: the Invites list's keyset order. */
export function byNewest(a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

/** True when `row` comes after `cursor` in the keyset order (createdAt desc, id desc). */
export function afterCursor(row: { createdAt: Date; id: string }, cursor: { createdAt: Date; id: string } | null | undefined): boolean {
  if (!cursor) return true;
  const t = row.createdAt.getTime();
  const c = cursor.createdAt.getTime();
  return t < c || (t === c && row.id < cursor.id);
}
