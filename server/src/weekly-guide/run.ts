import type { ServerEvents } from '../analytics/server-events.js';
import { normalizeEmail } from '../auth/users.js';
import { mailSendId, taggedLink } from '../email/mail-links.js';
import { MAIL_MEASUREMENT_RETENTION_MS, recordMailSend } from '../email/mail-measurement.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer, SendResult } from '../email/ports.js';
import { unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import { PRODUCT_NEWS_MOMENT_ID, recordWeeklyGuideSent, weeklyGuideFeature } from '../moments/ledger.js';
import { ladderOf } from '../prompts/feature-facts.js';
import type { GuidePerson, LedgerStore, UserLocale } from '../repositories/ports.js';
import { guideFeaturesOf, guidePersonSkip, guideProfilesOf, isGuideOwner, type GuideFeatureSwitches, type GuidePersonSkip } from './audience.js';
import { guidePath, WEEKLY_GUIDE_APPROVED, WEEKLY_GUIDE_ORDER, type GuideEntry } from './catalog.js';
import { pickGuide } from './pick.js';
import { isoWeekOf } from './week.js';
import { isReviewerEmail } from '../reviewers.js';

/**
 * MUT-2053 (epic MUT-2048, ADR-745): the Sunday mail that teaches each consenting owner one feature they do not use yet.
 *
 * It mails nobody while WEEKLY_GUIDE_MAIL is off, the order is not approved or no mailer is configured, and says which. A
 * person is mailed once an ISO week (`weekly-guide:<week>:<user>`) and never twice about the same feature: what they were
 * sent is read from `mail_sends`, kept whatever MAIL_LINK_TRACKING says, and from the moments ledger. A run that meets the
 * day's mail cap, runs out of time or fails on someone answers `incomplete`; the next run of the week goes on from there.
 * A dry run looks at everyone and sends and writes nothing, also while the mail is off. No address in the answer or the logs.
 */
const DAY_MS = 86_400_000;
const PAGE = 200;
const BUDGET_MS = 200_000;
/** The mail waits this long after a product-news mail to the same person. */
export const GUIDE_AFTER_NEWS_DAYS = 7;

export type WeeklyGuideOff = 'flag-off' | 'order-not-approved' | 'mailer-off';
export type WeeklyGuideSkip = GuidePersonSkip | 'not-an-owner' | 'already-sent' | 'recent-news' | 'suppressed' | 'nothing-left';

export interface WeeklyGuideRow {
  userId: string;
  locale: UserLocale;
  action: 'send' | 'skip';
  skip: WeeklyGuideSkip | null;
  guideId: string | null;
  /** The mailer's answer, or `failed` when a read threw; null on a skip or a dry run. */
  outcome: SendResult['status'] | null;
}

export interface WeeklyGuideSummary {
  week: string;
  dryRun: boolean;
  /** Why nobody is mailed; null when the mail is on. */
  skipped: WeeklyGuideOff | null;
  checked: number;
  /** Mailed, or in a dry run would be. */
  due: number;
  sent: number;
  duplicate: number;
  notSent: number;
  failed: number;
  passedOver: number;
  incomplete: boolean;
}

export interface WeeklyGuideRunOptions {
  /** The unguarded store: a job, not a principal's request. */
  store: LedgerStore;
  mailer: Mailer;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  now: Date;
  /** WEEKLY_GUIDE_MAIL. */
  enabled: boolean;
  /** PRODUCT_NEWS_HEBREW, the one switch for Hebrew promotional mail: off, a Hebrew reader is written to in English. */
  hebrew: boolean;
  origin: string;
  /** Signs the unsubscribe and link tokens (the session pepper). */
  pepper: string;
  /** MAIL_LINK_TRACKING: tagged links and `mail_sent`. Null = plain links, no event; the send is recorded all the same. */
  tracking: ServerEvents | null;
  features: GuideFeatureSwitches;
  dryRun: boolean;
  /** Basel, 2026-12-22: false in v1. True would mail people who never signed in. */
  includeNeverSignedIn?: boolean;
  order?: readonly GuideEntry[];
  approved?: boolean;
  pageSize?: number;
  budgetMs?: number;
}

const localeOf = (locale: UserLocale, hebrew: boolean): UserLocale => (locale === 'he' ? (hebrew ? 'he' : 'en') : locale === 'en' ? 'en' : 'ar');

export async function runWeeklyGuide(options: WeeklyGuideRunOptions): Promise<{ summary: WeeklyGuideSummary; rows: WeeklyGuideRow[] }> {
  const { store, dryRun, logger } = options;
  const week = isoWeekOf(options.now);
  const off = offReason(options);
  const rows: WeeklyGuideRow[] = [];
  if (off && !dryRun) return { summary: summarize(rows, week, dryRun, off, false), rows };

  const startedAt = Date.now();
  const deadline = startedAt + (options.budgetMs ?? BUDGET_MS);
  let incomplete = false;
  let after: string | null = null;
  pages: for (;;) {
    const page = await store.productNews.guidePeople({ after, limit: options.pageSize ?? PAGE });
    if (page.length === 0) break;
    after = page[page.length - 1]!.userId;
    for (const person of page) {
      if (Date.now() > deadline) {
        incomplete = true;
        break pages;
      }
      const { row, stop } = await rowFor(options, person, week, startedAt);
      rows.push(row);
      if (row.outcome === 'failed' || row.outcome === 'capped' || row.outcome === 'disabled') incomplete = true;
      if (stop) break pages;
    }
  }
  const summary = summarize(rows, week, dryRun, off, incomplete);
  logger.info({ job: 'weekly-guide', ...summary }, dryRun ? 'weekly guide dry run' : 'weekly guide sent');
  return { summary, rows };
}

function offReason(options: WeeklyGuideRunOptions): WeeklyGuideOff | null {
  if (!options.enabled) return 'flag-off';
  if (!(options.approved ?? WEEKLY_GUIDE_APPROVED)) return 'order-not-approved';
  return options.mailer.kind === 'noop' ? 'mailer-off' : null;
}

/** One person: passed over, due, or mailed. `stop`: the day's mail cap is met, so nobody after them can be mailed either. */
async function rowFor(options: WeeklyGuideRunOptions, person: GuidePerson, week: string, startedAt: number): Promise<{ row: WeeklyGuideRow; stop: boolean }> {
  const row: WeeklyGuideRow = { userId: person.userId, locale: localeOf(person.locale, options.hebrew), action: 'skip', skip: null, guideId: null, outcome: null };
  try {
    const next = await nextFor(options, person, row.locale, week);
    if ('skip' in next) return { row: { ...row, skip: next.skip }, stop: false };
    row.action = 'send';
    row.guideId = next.guide.guideId;
    if (options.dryRun) return { row, stop: false };
    const result = await sendGuide(options, person, row.locale, next.guide, week, startedAt);
    row.outcome = result.status;
    return { row, stop: result.status === 'disabled' || (result.status === 'capped' && result.scope === 'global') };
  } catch (err) {
    options.logger.error({ err, userId: person.userId }, 'weekly guide failed for one person; the next run tries again');
    return { row: { ...row, outcome: 'failed' }, stop: false };
  }
}

async function nextFor(options: WeeklyGuideRunOptions, person: GuidePerson, locale: UserLocale, week: string): Promise<{ guide: GuideEntry } | { skip: WeeklyGuideSkip }> {
  const { store, now } = options;
  const { userId } = person;
  const skip = guidePersonSkip(person, now, options.includeNeverSignedIn ?? false);
  if (skip) return { skip };
  const profiles = await guideProfilesOf(store, userId);
  if (!isGuideOwner(person, profiles)) return { skip: 'not-an-owner' };

  const [thisWeek, recorded, ledger] = await Promise.all([
    store.mailMeasurement.sendOf(mailSendId('weekly-guide', week, userId)),
    store.mailMeasurement.sentFeatures(userId, 'weekly-guide'),
    // As far back as `mail_sends` is kept: a send whose record was lost is still remembered here.
    store.moments.eventsOf(userId, new Date(now.getTime() - MAIL_MEASUREMENT_RETENTION_MS)),
  ]);
  const guides = ledger.flatMap((e) => weeklyGuideFeature(e) ?? []);
  if (thisWeek || guides.some((g) => g.week === week)) return { skip: 'already-sent' };
  const newsSince = now.getTime() - GUIDE_AFTER_NEWS_DAYS * DAY_MS;
  if (ledger.some((e) => e.momentId === PRODUCT_NEWS_MOMENT_ID && e.kind === 'sent' && e.at.getTime() > newsSince)) return { skip: 'recent-news' };
  if (await store.email.isSuppressed(normalizeEmail(person.email))) return { skip: 'suppressed' };

  const [{ used }, available] = await Promise.all([ladderOf(store, userId, now, { rungs: [], periodReviewedOnPhone: false }), guideFeaturesOf(store, userId, now, profiles, options.features)]);
  const guide = pickGuide({ order: options.order ?? WEEKLY_GUIDE_ORDER, used, sent: new Set([...recorded, ...guides.map((g) => g.feature)]), available, locale });
  return guide ? { guide } : { skip: 'nothing-left' };
}

async function sendGuide(options: WeeklyGuideRunOptions, person: GuidePerson, locale: UserLocale, { guideId, usedWhen }: GuideEntry, week: string, startedAt: number): Promise<SendResult> {
  const { store, logger, pepper, tracking } = options;
  const { userId } = person;
  const origin = options.origin.replace(/\/+$/, '');
  const id = mailSendId('weekly-guide', week, userId);
  const path = guidePath(guideId);
  const result = await options.mailer.send({
    to: person.email,
    template: 'weekly-guide',
    locale,
    vars: { guideId, link: tracking ? taggedLink(origin, pepper, id, 1, path) : `${origin}${path}`, offLink: `${origin}/mail-off?mail=weekly-guide#${mailOffToken(pepper, userId)}` },
    idempotencyKey: `weekly-guide:${week}:${userId}`,
    headers: unsubscribeHeaders(origin, 'weekly-guide', pepper, userId),
  });
  // A duplicate was mailed by a run that stopped before it could write this down (or was refused for good): never again either way.
  if (result.status !== 'sent' && result.status !== 'duplicate') return result;
  // When this mail left, not when the run began: a scanner's click is told by the first minute.
  const at = new Date(options.now.getTime() + (Date.now() - startedAt));
  await recordWeeklyGuideSent(store, { userId, week, guideId, feature: usedWhen, at }, logger);
  // MUT-2860: mail to the store reviewers is not measured.
  if (result.status === 'sent' && !isReviewerEmail(person.email)) await recordMailSend({ store, events: tracking, logger }, { id, userId, mail: 'weekly-guide', campaign: week, feature: usedWhen, locale, at });
  return result;
}

function summarize(rows: readonly WeeklyGuideRow[], week: string, dryRun: boolean, skipped: WeeklyGuideOff | null, incomplete: boolean): WeeklyGuideSummary {
  const outcomes = (...statuses: SendResult['status'][]) => rows.filter((r) => r.outcome !== null && statuses.includes(r.outcome)).length;
  return {
    week,
    dryRun,
    skipped,
    checked: rows.length,
    due: rows.filter((r) => r.action === 'send').length,
    sent: outcomes('sent'),
    duplicate: outcomes('duplicate'),
    notSent: outcomes('capped', 'suppressed', 'refused', 'disabled'),
    failed: outcomes('failed'),
    passedOver: rows.filter((r) => r.skip !== null).length,
    incomplete,
  };
}
