import { performance } from 'node:perf_hooks';
import { normalizeEmail } from '../auth/users.js';
import { daysBetween, type IsoDate } from '../dates.js';
import type { CalendarDay, Mailer, SendResult } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { EntitlementGrantRecord, LedgerStore, UserLocale } from '../repositories/ports.js';
import { trialStartDayOf } from './accountant-trial.js';
import { COVERING_STATUSES, profilePlanSubscriptions } from './entitlement.js';
import { pilotLastDayOf } from './pilot-end.js';

/**
 * MUT-1355 (epic MUT-1351, ADR-469, plan T11): the end of an after-pilot trial an accountant gave. Once a day
 * (`POST /jobs/v1/billing/accountant-trial-mail`, behind ACCOUNTANT_TRIALS) every live after-pilot trial (a grant with
 * `givenByUserId` and no cohort) near its last day gets the mail for the window it is in, and a push to the person's
 * phones:
 *
 *   ending   1 to 3 days before the last day (Asia/Jerusalem)   "Your free <plan> trial ends <date>"   Subscribe
 *   ended    1 to 3 days after it (the person is on Starter)    "Your free trial ended"               Subscribe
 *
 * A window, not a day: a missed run catches up the next day; the mailer's send log keeps `atrial:<grantId>:<stage>`
 * once, and the push follows only a mail sent this run, so each stage reaches a person once. A Change length makes a
 * new grant, so a lengthened trial starts its own pair. A trial given in the pilot is a pilot and gets the MUT-1101
 * series instead. Skipped: a person who pays (`paying`), or whom another live grant covers (`covered`).
 */
export const ACCOUNTANT_TRIAL_MAIL_STAGES = ['ending', 'ended'] as const;
export type AccountantTrialMailStage = (typeof ACCOUNTANT_TRIAL_MAIL_STAGES)[number];
/** Both windows are three days wide, on each side of the last day. */
export const ACCOUNTANT_TRIAL_WINDOW_DAYS = 3;
export const ACCOUNTANT_TRIAL_MAIL_TIME_BUDGET_MS = 200_000;
export type AccountantTrialMailSkip = 'paying' | 'covered' | 'suppressed';

const DAY_MS = 86_400_000;

/** The stage at `now` for a trial whose last covered day is `lastDay`, with the whole days to it; null outside both windows. */
export function accountantTrialStageOf(lastDay: IsoDate, now: Date): { stage: AccountantTrialMailStage; daysLeft: number } | null {
  const left = daysBetween(trialStartDayOf(now), lastDay);
  if (left >= 1 && left <= ACCOUNTANT_TRIAL_WINDOW_DAYS) return { stage: 'ending', daysLeft: left };
  if (left <= -1 && left >= -ACCOUNTANT_TRIAL_WINDOW_DAYS) return { stage: 'ended', daysLeft: 0 };
  return null;
}

export interface AccountantTrialMailRow {
  userId: string;
  grantId: string;
  stage: AccountantTrialMailStage;
  action: 'send' | 'skip';
  skip: AccountantTrialMailSkip | null;
  outcome: SendResult['status'] | null;
  pushed: number;
}

export interface AccountantTrialMailSummary {
  dryRun: boolean;
  checked: number;
  due: number;
  sent: number;
  duplicate: number;
  notSent: number;
  pushed: number;
  skipped: { paying: number; covered: number; suppressed: number };
  incomplete: boolean;
}

export interface AccountantTrialMailOptions {
  /** The unguarded store: a job, not a principal's request. */
  store: Pick<LedgerStore, 'billing' | 'users' | 'email'>;
  mailer: Mailer;
  push: PushService | null;
  logger: Logger;
  now: Date;
  /** Billing's Subscribe step on the portal. */
  subscribeLink: string;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: the run looks at nobody. */
  paymentsOpen?: boolean;
  dryRun: boolean;
  elapsedMs?: () => number;
  budgetMs?: number;
}

const calendarDayOf = (day: IsoDate): CalendarDay => {
  const [year, month, d] = day.split('-').map(Number);
  return { year: year!, month: month!, day: d! };
};

const isLive = (g: EntitlementGrantRecord, now: Date) => g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now);

export async function runAccountantTrialMail(options: AccountantTrialMailOptions): Promise<{ summary: AccountantTrialMailSummary; rows: AccountantTrialMailRow[] }> {
  const { store, now, dryRun } = options;
  const started = performance.now();
  const elapsed = options.elapsedMs ?? (() => performance.now() - started);
  const budget = options.budgetMs ?? ACCOUNTANT_TRIAL_MAIL_TIME_BUDGET_MS;
  // A day of slack on each side of the windows; the stage is decided on Jerusalem days below.
  const span = (ACCOUNTANT_TRIAL_WINDOW_DAYS + 1) * DAY_MS;
  const candidates = !options.paymentsOpen ? [] : await store.billing.accountantTrialCandidates({ endsAfter: new Date(now.getTime() - span), endsUpTo: new Date(now.getTime() + span) });

  const rows: AccountantTrialMailRow[] = [];
  let incomplete = false;
  for (const candidate of candidates) {
    if (elapsed() > budget) {
      incomplete = true;
      break;
    }
    const lastDay = pilotLastDayOf(candidate.grant.expiresAt!);
    const stage = accountantTrialStageOf(lastDay, now);
    if (!stage) continue;
    const row: AccountantTrialMailRow = { userId: candidate.userId, grantId: candidate.grant.id, stage: stage.stage, action: 'send', skip: null, outcome: null, pushed: 0 };
    try {
      row.skip = await skipReason(options, candidate.userId, candidate.email, candidate.grant);
      if (row.skip) row.action = 'skip';
      else if (!dryRun) {
        row.outcome = (await send(options, candidate, stage.stage, lastDay)).status;
        if (row.outcome === 'sent' && options.push?.enabled) {
          row.pushed = (await options.push.notifyUser(candidate.userId, { kind: 'accountant_trial', vars: { days: stage.daysLeft }, data: { stage: stage.stage } }, now)).sent;
        }
      }
    } catch (err) {
      // One person's failure costs only their notice; the next run tries again inside the window.
      options.logger.error({ err, stage: row.stage }, 'accountant trial mail failed for one person; the next run tries again');
      row.outcome = 'failed';
    }
    rows.push(row);
  }

  const summary = summarize(rows, dryRun, incomplete);
  options.logger.info({ accountantTrialMail: summary }, dryRun ? 'accountant trial mail dry run' : 'accountant trial mail run');
  return { summary, rows };
}

async function skipReason(options: AccountantTrialMailOptions, userId: string, email: string, grant: EntitlementGrantRecord): Promise<AccountantTrialMailSkip | null> {
  const { store, now } = options;
  const summary = await store.billing.summaryOf(userId);
  if (profilePlanSubscriptions(summary.subscriptions).some((s) => COVERING_STATUSES.has(s.status))) return 'paying';
  // Another live grant of theirs (an operator's, or a later trial) covers them past this one.
  const others = (await store.billing.grantsOfUsers([userId])).filter((g) => g.id !== grant.id && isLive(g, now) && (g.expiresAt === null || g.expiresAt > grant.expiresAt!));
  if (others.length > 0) return 'covered';
  if (await store.email.isSuppressed(normalizeEmail(email))) return 'suppressed';
  return null;
}

async function send(options: AccountantTrialMailOptions, candidate: { userId: string; email: string; locale: UserLocale; grant: EntitlementGrantRecord }, stage: AccountantTrialMailStage, lastDay: IsoDate): Promise<SendResult> {
  const giver = candidate.grant.givenByUserId ? await options.store.users.getById(candidate.grant.givenByUserId) : null;
  const vars = { plan: candidate.grant.tier.toLowerCase() as 'solo' | 'business' | 'firm', lastDay: calendarDayOf(lastDay), accountantName: giver?.displayName ?? null, link: options.subscribeLink };
  return options.mailer.send({
    to: candidate.email,
    locale: candidate.locale,
    template: stage === 'ending' ? 'accountant-trial-ending' : 'accountant-trial-ended',
    vars,
    idempotencyKey: `atrial:${candidate.grant.id}:${stage}`,
  });
}

function summarize(rows: readonly AccountantTrialMailRow[], dryRun: boolean, incomplete: boolean): AccountantTrialMailSummary {
  const count = (pick: (r: AccountantTrialMailRow) => boolean) => rows.filter(pick).length;
  return {
    dryRun,
    checked: rows.length,
    due: count((r) => r.action === 'send'),
    sent: count((r) => r.outcome === 'sent'),
    duplicate: count((r) => r.outcome === 'duplicate'),
    notSent: count((r) => r.outcome !== null && r.outcome !== 'sent' && r.outcome !== 'duplicate'),
    pushed: rows.reduce((n, r) => n + r.pushed, 0),
    skipped: { paying: count((r) => r.skip === 'paying'), covered: count((r) => r.skip === 'covered'), suppressed: count((r) => r.skip === 'suppressed') },
    incomplete,
  };
}
