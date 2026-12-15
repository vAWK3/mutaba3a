import type { AccountantInviteRow } from '../../api/client';
import { ApiError, apiErrorReason } from '../../api/client';

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the desk's Invites tab, as pure rules. One table of both directions: who needs
 * whom to answer, which row offers which one action, and how a refusal reads. The server holds the real limits; these
 * only decide what to show.
 */

export type InviteFilter = 'all' | 'in' | 'out';
export const INVITE_FILTERS: readonly InviteFilter[] = ['all', 'in', 'out'];

const DAY_MS = 86_400_000;
/** A request lives 14 days from its send or last resend, so `expiresAt` minus this is when it last went out. */
const REQUEST_TTL_DAYS = 14;
/** "Send again" on a pending request waits this long (the deck's F5). */
const RESEND_AFTER_DAYS = 3;
/** After a decline the address cannot be asked again for this long (ADR-626 d3). */
const COOL_OFF_DAYS = 7;
export const NOTE_MAX = 500;

/** A cancelled request leaves the list at once; the server still sends it for 90 days. */
export const shownInvites = (rows: readonly AccountantInviteRow[]): AccountantInviteRow[] => rows.filter((row) => row.status !== 'cancelled');

const rank = (row: AccountantInviteRow) => (row.direction === 'incoming' && row.status === 'pending' ? 0 : row.status === 'pending' ? 1 : 2);

/** Incoming pending first, then outgoing pending, then the rest, each newest first. */
export function sortInvites(rows: readonly AccountantInviteRow[]): AccountantInviteRow[] {
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

export function filterInvites(rows: readonly AccountantInviteRow[], filter: InviteFilter): AccountantInviteRow[] {
  return filter === 'all' ? [...rows] : rows.filter((row) => (filter === 'in' ? row.direction === 'incoming' : row.direction === 'outgoing'));
}

/** The tab's n: invites that wait for someone, both ways. */
export const waitingCount = (rows: readonly AccountantInviteRow[]): number => shownInvites(rows).filter((row) => row.status === 'pending').length;

export interface InviteCounts {
  all: number;
  in: number;
  out: number;
}
export function inviteCounts(rows: readonly AccountantInviteRow[]): InviteCounts {
  const shown = shownInvites(rows);
  return { all: shown.length, in: shown.filter((row) => row.direction === 'incoming').length, out: shown.filter((row) => row.direction === 'outgoing').length };
}

/** When a declined request can be asked again. */
export const coolOffEnds = (row: AccountantInviteRow): Date | null =>
  row.direction === 'outgoing' && row.status === 'declined' && row.respondedAt ? new Date(new Date(row.respondedAt).getTime() + COOL_OFF_DAYS * DAY_MS) : null;

/** The row's one action (two for an incoming invite: Decline beside Accept). */
export type InviteAction =
  | { kind: 'answer' }
  | { kind: 'cancel'; resendable: boolean }
  | { kind: 'resend' }
  | { kind: 'again' }
  | { kind: 'wait'; until: Date }
  | { kind: 'none' };

export function actionOf(row: AccountantInviteRow, now: Date): InviteAction {
  if (row.direction === 'incoming') return row.status === 'pending' ? { kind: 'answer' } : { kind: 'none' };
  if (row.status === 'pending') {
    const sentAt = new Date(row.expiresAt).getTime() - REQUEST_TTL_DAYS * DAY_MS;
    return { kind: 'cancel', resendable: now.getTime() >= sentAt + RESEND_AFTER_DAYS * DAY_MS };
  }
  if (row.status === 'expired') return { kind: 'resend' };
  if (row.status === 'declined') {
    const until = coolOffEnds(row);
    return until && until.getTime() > now.getTime() ? { kind: 'wait', until } : { kind: 'again' };
  }
  return { kind: 'none' };
}

/** Whole seconds a 429 asked the sender to wait, or null when the server named none. */
export function retryAfterOf(error: unknown): number | null {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { retryAfterSeconds?: unknown } | null;
  const seconds = typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : error.retryAfterSeconds;
  return typeof seconds === 'number' && seconds > 0 ? seconds : null;
}

/** Where a send's refusal goes: a banner key (the drawer's one error slot), with the wait's moment for a 429. */
export type SendRefusal = { key: string; retryAt?: Date; refetch?: boolean };

export function sendRefusalOf(error: unknown, now: Date): SendRefusal {
  if (!(error instanceof ApiError)) return { key: 'hosted.desk.errors.failed' };
  if (error.code === 'RATE_LIMITED') {
    const seconds = retryAfterOf(error);
    return seconds === null ? { key: 'hosted.desk.errors.rateLimited' } : { key: 'hosted.invites.errors.limitedUntil', retryAt: new Date(now.getTime() + seconds * 1000) };
  }
  if (error.code === 'ACCOUNTANT_NOT_APPROVED') return { key: 'hosted.desk.errors.notApproved', refetch: true };
  if (error.code === 'VALIDATION_FAILED' && apiErrorReason(error) === 'ADDRESS_REFUSED') return { key: 'hosted.desk.errors.addressRefused' };
  if (error.code === 'NETWORK') return { key: 'hosted.sharing.invite.errors.unreachable' };
  return { key: 'hosted.desk.errors.failed' };
}

/** The accountant's own address cannot be invited: the form says so before it sends. */
export const isOwnAddress = (email: string, own: string): boolean => email.trim().toLowerCase() === own.trim().toLowerCase();
