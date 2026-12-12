import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { dueStateOf, localClockOf, localDateOf, weekdayOf } from './clock.js';
import type { SupportSettingsRecord } from './settings.js';

/**
 * The desk's morning digest: one mail to every operator when the working day starts, saying how many threads wait for a
 * reply, how many of them are late and how many are P1, with the console link. It is the safety net behind the push on a
 * new thread (a phone that was off, a push that never arrived). Counts only: never a text, a name or an address.
 *
 * It rides the desk's ten-minute sweep (sweep.ts) instead of a scheduler job of its own: a sweep that lands in the first
 * hour of a working day (the settings' days, start hour, holidays and zone) sends it, and the mail's idempotency key
 * (operator and local day) makes every later sweep in that hour send nothing. Nothing waiting, nothing sent.
 */
export const DIGEST_WINDOW_MINUTES = 60;
/** More than any desk holds open at once; the count stops here. */
const DIGEST_THREAD_CAP = 500;

export interface SupportDigestSummary {
  /** The local day the digest is for, or null when this run is outside the window. */
  day: string | null;
  waiting: number;
  sent: number;
}

/** The local day when `now` falls in the first hour of a working day, else null. */
export function digestDayOf(now: Date, settings: Pick<SupportSettingsRecord, 'timezone' | 'workingDays' | 'startMinute' | 'holidays'>): string | null {
  const day = localDateOf(now, settings.timezone);
  if (!settings.workingDays.includes(weekdayOf(day)) || settings.holidays.includes(day)) return null;
  const [hours, minutes] = localClockOf(now, settings.timezone).time.split(':').map(Number) as [number, number];
  const minute = hours * 60 + minutes;
  return minute >= settings.startMinute && minute < settings.startMinute + DIGEST_WINDOW_MINUTES ? day : null;
}

export async function runSupportDigest(deps: { store: Pick<LedgerStore, 'support'>; mailer: Mailer; logger: Pick<Logger, 'info' | 'warn'>; now: Date; origin: string }): Promise<SupportDigestSummary> {
  const { store, mailer, now } = deps;
  const settings = await store.support.settings();
  const day = digestDayOf(now, settings);
  if (!day) return { day: null, waiting: 0, sent: 0 };
  const open = await store.support.queue({ statuses: ['open'], limit: DIGEST_THREAD_CAP, after: null });
  if (open.length === 0) return { day, waiting: 0, sent: 0 };
  const vars = {
    waiting: open.length,
    late: open.filter((t) => dueStateOf({ replyBy: t.replyBy, priority: t.priority, now }, settings) === 'late').length,
    p1: open.filter((t) => t.priority === 'P1').length,
    link: `${deps.origin}/operator/support`,
  };
  let sent = 0;
  for (const operator of await store.support.operators()) {
    try {
      const result = await mailer.send({ to: operator.email, template: 'support-digest', locale: operator.locale, vars, idempotencyKey: `support-digest:${day}:${operator.userId}` });
      if (result.status === 'sent') sent += 1;
    } catch (err) {
      deps.logger.warn({ err, event: 'support_digest_failed' }, 'support digest mail not sent');
    }
  }
  return { day, waiting: open.length, sent };
}
