import { mailWanted } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { DailyCheckinCandidate, DailyCheckinChannel, DailyCheckinResult, LedgerStore } from '../repositories/ports.js';
import { checkinVariant, dueCheckinDay, minutesOf, resolveDailyCheckin } from './daily-checkin.js';
import type { DailyCheckinMail } from './daily-checkin-mail.js';
import { localDayBounds } from './local-time.js';
import { isQuietMinutes } from './quiet-hours.js';
import { momentEntry } from '../moments/catalog.js';
import { recordServerPush, serverEventId } from '../moments/ledger.js';

/**
 * MUT-1002 (ADR-385): the daily check-in sweep, every 15 minutes by Cloud Scheduler (the ADR-184 job pattern: job token,
 * unguarded store, keyset pages, a per-run cap, a try/catch per person, counts only in the logs).
 *
 *   for each live person with push or email on (pages of `batch`):
 *     their slot (time, days, zone) in (now - 15 min, now]?          no ──► not due (a missed slot is never sent late)
 *     the slot in 21:00–08:30?                                       yes ──► skipped: quiet_hours (defence in depth)
 *     for each channel on: claim (person, local day, channel)         lost ──► already handled today
 *       anything logged that local day (any profile, any device)?   yes ──► LOGGED_TODAY
 *       push: every live phone, {kind: daily_checkin}               none ──► NO_DEVICE
 *       email: one mail, the deck's wording of the day              not wired (MUT-615) ──► MAIL_UNAVAILABLE
 *
 * One message per person and channel, however many profiles. Outside MUT-601's cap (opt-in, ADR-385). The server sends
 * no analytics (ADR-090, MUT-1005): `daily_checkin_sent` and `daily_checkin_skipped` are log lines, and the send log
 * holds the counts the dashboard reads.
 */
export const DAILY_CHECKIN_POLICY = { batch: 200, maxPerRun: 20_000 } as const;

export interface DailyCheckinSweepSummary {
  looked: number;
  due: number;
  sent: number;
  skipped: number;
  failed: number;
  incomplete: boolean;
}

export interface DailyCheckinSweepOptions {
  store: LedgerStore;
  push: PushService;
  mail: DailyCheckinMail;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  now: Date;
}

type Skip = 'logged_today' | 'quiet_hours' | 'no_device' | 'mail_unavailable';

export async function runDailyCheckinSweep(options: DailyCheckinSweepOptions): Promise<DailyCheckinSweepSummary> {
  const summary: DailyCheckinSweepSummary = { looked: 0, due: 0, sent: 0, skipped: 0, failed: 0, incomplete: false };
  let after: string | undefined;
  for (;;) {
    if (summary.looked >= DAILY_CHECKIN_POLICY.maxPerRun) {
      summary.incomplete = true;
      break;
    }
    const people = await options.store.dailyCheckin.candidates({ limit: DAILY_CHECKIN_POLICY.batch, after });
    for (const person of people) {
      summary.looked += 1;
      try {
        await sweepOne(options, person, summary);
      } catch (err) {
        summary.failed += 1;
        options.logger.error({ err, event: 'daily_checkin_failed' }, 'daily check-in not swept');
      }
    }
    if (people.length < DAILY_CHECKIN_POLICY.batch) break;
    after = people[people.length - 1]!.userId;
  }
  if (summary.incomplete) options.logger.warn({ event: 'daily_checkin_sweep_incomplete', looked: summary.looked }, 'daily check-in sweep stopped at its cap');
  return summary;
}

async function sweepOne(options: DailyCheckinSweepOptions, person: DailyCheckinCandidate, summary: DailyCheckinSweepSummary): Promise<void> {
  const { store, now } = options;
  const prefs = resolveDailyCheckin(person.reminderPrefs, person.fallbackTimezone);
  const day = dueCheckinDay(prefs, now);
  if (day === null) return;
  summary.due += 1;
  const channels: DailyCheckinChannel[] = [...(prefs.push ? (['PUSH'] as const) : []), ...(prefs.email ? (['EMAIL'] as const) : [])];
  if (isQuietMinutes(minutesOf(prefs.time))) {
    for (const channel of channels) skip(options, summary, channel, 'quiet_hours');
    return;
  }
  const claimed: DailyCheckinChannel[] = [];
  for (const channel of channels) if (await store.dailyCheckin.claimSend({ userId: person.userId, localDate: day, channel, at: now })) claimed.push(channel);
  if (claimed.length === 0) return;
  const { from, to } = localDayBounds(prefs.timezone, day);
  const logged = await store.dailyCheckin.loggedBetween(person.userId, from, to);
  const variant = checkinVariant(day);
  for (const channel of claimed) {
    let result: DailyCheckinResult;
    if (logged) result = 'LOGGED_TODAY';
    else if (channel === 'PUSH') result = await viaPush(options, person.userId, variant);
    else if (!mailWanted((await store.users.getById(person.userId))?.mailPrefs, 'dailyCheckin')) result = 'MAIL_UNAVAILABLE';
    else {
      const outcome = await options.mail.send({ userId: person.userId, email: person.email, locale: person.locale, localDate: day, variant });
      result = outcome === 'sent' ? 'SENT' : outcome === 'unavailable' ? 'MAIL_UNAVAILABLE' : 'FAILED';
    }
    await store.dailyCheckin.finishSend({ userId: person.userId, localDate: day, channel, result });
    if (result === 'SENT' && channel === 'PUSH') {
      // MUT-1224 (ADR-441): a server push in the moments ledger, once per person and local day (the claim already makes it once).
      await recordServerPush(store, { userId: person.userId, entry: momentEntry('push.daily_checkin')!, at: now, clientEventId: serverEventId('checkin', person.userId, day) }, options.logger);
    }
    if (result === 'SENT') {
      summary.sent += 1;
      options.logger.info({ event: 'daily_checkin_sent', channel: channel.toLowerCase() }, 'daily check-in sent');
    } else if (result === 'FAILED') summary.failed += 1;
    else skip(options, summary, channel, result === 'LOGGED_TODAY' ? 'logged_today' : result === 'NO_DEVICE' ? 'no_device' : 'mail_unavailable');
  }
}

async function viaPush(options: DailyCheckinSweepOptions, userId: string, variant: 1 | 2 | 3): Promise<DailyCheckinResult> {
  if (!options.push.enabled) return 'NO_DEVICE';
  // The service pushes every live phone and drops the tokens FCM says are gone; nothing sent and nothing failed means
  // there was no live phone (or only dead tokens, now removed).
  const pushed = await options.push.notifyUser(userId, { kind: 'daily_checkin', vars: { variant }, data: {} }, options.now);
  if (pushed.sent > 0) return 'SENT';
  return pushed.failed === 0 ? 'NO_DEVICE' : 'FAILED';
}

function skip(options: DailyCheckinSweepOptions, summary: DailyCheckinSweepSummary, channel: DailyCheckinChannel, reason: Skip): void {
  summary.skipped += 1;
  options.logger.info({ event: 'daily_checkin_skipped', channel: channel.toLowerCase(), reason }, 'daily check-in skipped');
}
