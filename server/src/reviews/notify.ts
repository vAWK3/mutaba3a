import { randomUUID } from 'node:crypto';
import type { Mailer } from '../email/ports.js';
import { mailOffToken } from '../email/mail-off-token.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import { featureOnFor } from '../features.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { localClock } from '../reminders/local-time.js';
import { latestSentVersion, liveDecisionsOn, statusOf } from './status.js';
import type { LocalizedText, ReviewEventRecord, ReviewItemState } from './records.js';

/**
 * MUT-2259 (epic MUT-2250, ux.md §6): the reviewer hears about open items by one mail a day.
 *
 *   in 08:00–09:00 Asia/Jerusalem, not on Saturday (no mail Friday 14:00 to Saturday night)?   no ──► nothing
 *   nothing open for him                                                                          ──► nothing
 *   already mailed him this local day                                                             ──► nothing
 *   an item became open (new, new version, meeting answer) after the last mail, and he has not
 *     opened it since it did                                                                     ──► mail (that reason)
 *   the last mail was 3 days ago or more, was not a reminder, and an item has waited 3 days     ──► mail (reminder)
 *
 * It rides the support desk's ten-minute sweep, as the desk's morning digest does: the first sweep after 08:00 sends it,
 * the mail's idempotency key (`review_open:<user>:<day>`) and the `notice_sent` event keep every later one quiet. Titles
 * only, never an item's text. The mail is in the accountant-notices category (its unsubscribe and mail-off page).
 */
export const REVIEW_NOTICE_ZONE = 'Asia/Jerusalem';
export const NOTICE_START_MINUTES = 8 * 60;
export const NOTICE_WINDOW_MINUTES = 60;
export const REMINDER_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** Titles listed in the mail; the rest are "+ n". */
export const NOTICE_MAX_TITLES = 8;
/** More than a reviewer holds open at once; the read stops here. */
const NOTICE_ITEM_CAP = 100;

export type NoticeReason = 'new_item' | 'new_version' | 'meeting_answer' | 'reminder';
export type OpenReason = Exclude<NoticeReason, 'reminder'>;

/** One item waiting for the reviewer, as the planner needs it. */
export interface OpenItemFact {
  id: string;
  title: LocalizedText;
  /** 'to_confirm' items come first in his list, then questions, then pages (ux.md: To confirm → To answer → To approve). */
  group: 0 | 1 | 2;
  openedAt: Date;
  reason: OpenReason;
  /** When he last opened it; null when never. */
  seenAt: Date | null;
}

export interface LastNotice {
  at: Date;
  reason: NoticeReason;
}

export type NoticePlan = { send: false; why: 'outside_window' | 'shabbat' | 'nothing_open' | 'already_today' | 'nothing_new' } | { send: true; reason: NoticeReason; day: string; items: OpenItemFact[] };

/** The item's group, the moment it became open for him and why; null when it is not his to act on. */
export function openFactOf(state: ReviewItemState, seenAt: Date | null): OpenItemFact | null {
  const status = statusOf(state);
  if (status !== 'open' && status !== 'to_confirm') return null;
  const version = latestSentVersion(state.versions);
  if (!version || version.sentAt === null) return null;
  const base = { id: state.item.id, title: state.item.title, seenAt };
  if (status === 'to_confirm') {
    const meeting = liveDecisionsOn(state.decisions, version.id).at(-1)!;
    return { ...base, group: 0, openedAt: meeting.createdAt, reason: 'meeting_answer' };
  }
  return { ...base, group: state.item.kind === 'question' ? 1 : 2, openedAt: version.sentAt, reason: version.n > 1 ? 'new_version' : 'new_item' };
}

/** His list's order: the group, then the newest first. */
export function noticeOrder(items: readonly OpenItemFact[]): OpenItemFact[] {
  return [...items].sort((a, b) => a.group - b.group || b.openedAt.getTime() - a.openedAt.getTime() || a.id.localeCompare(b.id));
}

/** Pure: whether to mail him now, and why. */
export function planNotice(input: { now: Date; items: readonly OpenItemFact[]; last: LastNotice | null }): NoticePlan {
  const clock = localClock(REVIEW_NOTICE_ZONE, input.now);
  if (clock.minutes < NOTICE_START_MINUTES || clock.minutes >= NOTICE_START_MINUTES + NOTICE_WINDOW_MINUTES) return { send: false, why: 'outside_window' };
  if (clock.weekday === 'sat') return { send: false, why: 'shabbat' };
  if (input.items.length === 0) return { send: false, why: 'nothing_open' };
  const { last } = input;
  if (last && localClock(REVIEW_NOTICE_ZONE, last.at).date === clock.date) return { send: false, why: 'already_today' };
  const items = noticeOrder(input.items);
  const fresh = items.filter((i) => (last === null || i.openedAt > last.at) && (i.seenAt === null || i.seenAt < i.openedAt));
  if (fresh.length > 0) {
    const newest = fresh.reduce((a, b) => (b.openedAt > a.openedAt ? b : a));
    return { send: true, reason: newest.reason, day: clock.date, items };
  }
  const now = input.now.getTime();
  if (last && last.reason !== 'reminder' && now - last.at.getTime() >= REMINDER_AFTER_MS && items.some((i) => now - i.openedAt.getTime() >= REMINDER_AFTER_MS)) {
    return { send: true, reason: 'reminder', day: clock.date, items };
  }
  return { send: false, why: 'nothing_new' };
}

/** The title in his language, else the first one written (Hebrew first: the pilot reads Hebrew). */
export function titleIn(title: LocalizedText, locale: UserLocale): string {
  return title[locale] ?? title.he ?? title.ar ?? title.en ?? '';
}

export function lastNoticeOf(event: ReviewEventRecord | null): LastNotice | null {
  if (!event) return null;
  const reason = (event.metadata as { reason?: unknown } | null)?.reason;
  return { at: event.createdAt, reason: reason === 'new_item' || reason === 'new_version' || reason === 'meeting_answer' || reason === 'reminder' ? reason : 'new_item' };
}

/** The reviewer's place in the portal (Basel's layout B), opened on one item. */
export function reviewItemLink(origin: string, itemId: string): string {
  return `${origin.replace(/\/+$/, '')}/client-books/reviews?item=${encodeURIComponent(itemId)}&via=email`;
}

export interface ReviewNoticeSummary {
  reviewers: number;
  sent: number;
  failed: number;
}

export interface ReviewNoticeEvents {
  info(fields: Record<string, unknown>, message: string): void;
}

/**
 * Mails every reviewer whose desk is on (REVIEW_DESK, or his `review_desk` grant) what the planner says. A failure with
 * one reviewer never stops the others.
 */
export async function runReviewNotices(deps: {
  store: Pick<LedgerStore, 'reviewDesk' | 'users' | 'features'>;
  mailer: Mailer;
  logger: Pick<Logger, 'info' | 'warn'>;
  events: ReviewNoticeEvents;
  now: Date;
  origin: string;
  pepper: string;
  /** REVIEW_DESK: on for every reviewer. */
  deskOnForAll: boolean;
}): Promise<ReviewNoticeSummary> {
  const { store, now } = deps;
  const origin = deps.origin.replace(/\/+$/, '');
  const summary: ReviewNoticeSummary = { reviewers: 0, sent: 0, failed: 0 };
  if (localClockWindowClosed(now)) return summary;
  for (const { userId } of await store.reviewDesk.listReviewers()) {
    summary.reviewers += 1;
    try {
      if (!(await featureOnFor(store, userId, 'review_desk', deps.deskOnForAll === true))) continue;
      const user = await store.users.getById(userId);
      if (!user || user.status !== 'ACTIVE' || !mailWanted(user.mailPrefs, 'accountantNotices')) continue;
      const records = await store.reviewDesk.listItems({ reviewerUserId: userId, statuses: ['open', 'to_confirm'], limit: NOTICE_ITEM_CAP });
      const seen = await store.reviewDesk.seenAt(userId, records.map((r) => r.id));
      const items: OpenItemFact[] = [];
      for (const record of records) {
        const state = await store.reviewDesk.getItem(record.id);
        const fact = state ? openFactOf(state, seen.get(record.id) ?? null) : null;
        if (fact) items.push(fact);
      }
      const plan = planNotice({ now, items, last: lastNoticeOf(await store.reviewDesk.lastNotice(userId)) });
      if (!plan.send) continue;
      const locale = user.locale;
      const result = await deps.mailer.send({
        to: user.email,
        template: 'review-open',
        locale,
        vars: {
          count: plan.items.length,
          allQuestions: plan.items.every((i) => i.group === 1),
          titles: plan.items.slice(0, NOTICE_MAX_TITLES).map((i) => titleIn(i.title, locale)),
          more: Math.max(0, plan.items.length - NOTICE_MAX_TITLES),
          link: reviewItemLink(origin, plan.items[0]!.id),
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, userId)}`,
        },
        idempotencyKey: `review_open:${userId}:${plan.day}`,
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, userId),
      });
      if (result.status !== 'sent') {
        if (result.status !== 'duplicate') summary.failed += 1;
        continue;
      }
      await store.reviewDesk.appendEvents([{ id: randomUUID(), itemId: null, action: 'notice_sent', actorKind: 'system', actorId: null, metadata: { reviewerUserId: userId, reason: plan.reason, open: plan.items.length }, createdAt: now }]);
      summary.sent += 1;
      deps.events.info({ event: 'review_notice_sent', reason: plan.reason, open: plan.items.length }, 'review_notice_sent');
    } catch (err) {
      summary.failed += 1;
      deps.logger.warn({ err, event: 'review_notice_failed' }, 'review notice not sent');
    }
  }
  return summary;
}

/** Outside 08:00–09:00 Jerusalem nobody is read at all (the sweep runs every ten minutes all day). */
function localClockWindowClosed(now: Date): boolean {
  const { minutes } = localClock(REVIEW_NOTICE_ZONE, now);
  return minutes < NOTICE_START_MINUTES || minutes >= NOTICE_START_MINUTES + NOTICE_WINDOW_MINUTES;
}
