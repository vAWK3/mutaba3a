import { CADENCE_PER_DAY, CADENCE_PER_WEEK, cadenceExclusion, DAILY_SEND_CAP, dayWindow, weekWindow } from '../../accountant-messages/rules.js';
import { ApiError } from '../../errors.js';
import type { RateLimiter } from '../../rate-limit.js';
import type { LedgerStore } from '../../repositories/ports.js';
import type { ConversationLogRow, SupportMessageRecord } from '../records.js';
import type { ThreadSide } from './policy.js';

/**
 * MUT-1711 (ADR-508 §4 "Abuse controls", "Cadence is for broadcasts only"): the rules of writing in an `accountant` thread.
 *
 *   - Rate: a client writes at most 20 messages an hour in a thread, an accountant 30; then 429 RATE_LIMITED with
 *     Retry-After (reason THREAD_RATE).
 *   - Block: any owner of the profile who blocked the accountant stops the accountant's writes: 403 THREAD_BLOCKED, no
 *     detail. The grant is untouched (ending access is its own act on Sharing).
 *   - Cadence (ADR-393): only an accountant's message that starts a conversation (no client message since their last
 *     one) counts, with the broadcasts: 1 a day and 3 a week per client book, and the 20 a day of the accountant's sends.
 *     A reply after the client wrote is a conversation: uncapped by cadence, the rate applies. 429 RATE_LIMITED, reason
 *     CADENCE_DAY, CADENCE_WEEK or DAILY_SENDS.
 */
export const CLIENT_MESSAGES_PER_HOUR = 20;
export const ACCOUNTANT_MESSAGES_PER_HOUR = 30;
export const THREAD_RATE_WINDOW_MS = 3_600_000;

export interface ThreadLimiters {
  client: RateLimiter;
  accountant: RateLimiter;
}

export async function checkRate(limiters: ThreadLimiters, threadId: string, side: ThreadSide, now: Date, retryAfter: (seconds: number) => void): Promise<void> {
  const decision = await limiters[side].check(`thread:${threadId}:${side}`, now);
  if (!decision.allowed) retryAfter(decision.retryAfterSeconds);
  if (!decision.allowed) throw new ApiError('RATE_LIMITED', 'Too many messages; try again later', { reason: 'THREAD_RATE', retryAfterSeconds: decision.retryAfterSeconds });
}

export async function checkNotBlocked(store: Pick<LedgerStore, 'accountantMessages'>, accountantUserId: string, owners: readonly string[]): Promise<void> {
  if ((await store.accountantMessages.blockedAmong(accountantUserId, owners)).size > 0) throw new ApiError('THREAD_BLOCKED', 'Not allowed');
}

/**
 * When a thread's direct accountant messages started a conversation, in order: the accountant's first, and each one with
 * no client message since the accountant's previous message. The log's first row may be the thread's last message before
 * the window.
 */
export function startersOf(rows: readonly Pick<ConversationLogRow, 'authorKind' | 'sendId' | 'createdAt'>[]): Date[] {
  const starts: Date[] = [];
  let accountantWrote = false;
  let clientSince = false;
  for (const row of rows) {
    if (row.authorKind === 'person') {
      clientSince = true;
      continue;
    }
    if (row.authorKind !== 'accountant') continue;
    // A broadcast counts through its send (cadenceOf); it still makes the next direct message a new start.
    if ((!accountantWrote || !clientSince) && row.sendId === null) starts.push(row.createdAt);
    accountantWrote = true;
    clientSince = false;
  }
  return starts;
}

/** Whether the accountant's next message in this thread starts a conversation. */
export function startsConversation(messages: readonly Pick<SupportMessageRecord, 'authorKind'>[]): boolean {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const kind = messages[i]!.authorKind;
    if (kind === 'person') return false;
    if (kind === 'accountant') return true;
  }
  return true;
}

const within = (at: Date, w: { from: Date; to: Date }) => at.getTime() >= w.from.getTime() && at.getTime() < w.to.getTime();

/** The cadence and the daily cap, for a conversation-starting message of the accountant to this book now. */
export async function checkStarterCadence(store: Pick<LedgerStore, 'accountantMessages' | 'support'>, input: { accountantUserId: string; organizationId: string; now: Date }): Promise<void> {
  const day = dayWindow(input.now);
  const week = weekWindow(input.now);
  const since = new Date(Math.min(day.from.getTime(), week.from.getTime()));
  const [sends, pending, log] = await Promise.all([
    store.accountantMessages.cadenceOf(input.accountantUserId, [input.organizationId], { dayFrom: day.from, dayTo: day.to, weekFrom: week.from, weekTo: week.to }),
    store.accountantMessages.pendingOf(input.accountantUserId, { monthFrom: day.from, monthTo: day.to, dayFrom: day.from, dayTo: day.to }),
    store.support.accountantConversationLog({ accountantUserId: input.accountantUserId, since }),
  ]);
  const byThread = new Map<string, ConversationLogRow[]>();
  for (const row of log) byThread.set(row.threadId, [...(byThread.get(row.threadId) ?? []), row]);
  let startsToday = 0;
  const book = { day: sends.get(input.organizationId)?.day ?? 0, week: sends.get(input.organizationId)?.week ?? 0 };
  for (const rows of byThread.values()) {
    const starts = startersOf(rows);
    startsToday += starts.filter((at) => within(at, day)).length;
    if (rows[0]?.organizationId !== input.organizationId) continue;
    book.day += starts.filter((at) => within(at, day)).length;
    book.week += starts.filter((at) => within(at, week)).length;
  }
  if (pending.sendsToday + startsToday >= DAILY_SEND_CAP) throw new ApiError('RATE_LIMITED', 'You can start 20 conversations a day', { reason: 'DAILY_SENDS', max: DAILY_SEND_CAP });
  const exclusion = cadenceExclusion(book);
  if (exclusion) throw new ApiError('RATE_LIMITED', 'This client was messaged enough for now', { reason: exclusion, perDay: CADENCE_PER_DAY, perWeek: CADENCE_PER_WEEK });
}
