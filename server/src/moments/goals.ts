import type { LedgerStore, MomentEventRecord } from '../repositories/ports.js';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';
import type { ConsentSource } from '../consent/rules.js';
import type { MomentEventKind } from './budget.js';
import { MOMENTS_CATALOG, type MomentEntry, type MomentsCatalog } from './catalog.js';
import { ledgerRow, serverEventId } from './ledger.js';

/**
 * MUT-1232 (epic MUT-1222, ADR-444): goals. Every catalog moment names a `goal` (what a person doing the thing looks like)
 * and a `goalWindowDays`; a nightly job counts, per person, whether they reached it in the window after the moment was
 * shown, and writes one `goal` row. No PostHog: the facts are the product's own data (`GoalFactsRepository`), and for
 * what only a device knows (App Lock on, an update installed) the person's own `accept` answer in the ledger.
 *
 * Two groups of people are followed the same way, so their rates compare like with like:
 *   shown    the first `shown` row (a push: `sent`) per person and moment; the window starts there
 *   holdout  the `suppressed` row with reason `holdout` (`holdout.ts`), written when a held-out person would have been
 *            shown the moment; the window starts there
 * The goal row's `at` is the group row's `at` (the window's start), not when the goal happened (that is `meta.achievedAt`),
 * so a 30-day view counts people exposed in the last 30 days and a goal that lands later still counts for them.
 */
export const DEFAULT_GOAL_WINDOW_DAYS = 14;
/** The longest look-back: the operator's view reads 90 days of exposure. */
export const GOAL_LOOKBACK_DAYS = 90;
const DAY_MS = 86_400_000;
const WRITE_BATCH = 200;

/** What a person did, found in the product's own tables (never in analytics). Counted from the cohort's start. */
export type GoalFact =
  | { kind: 'entry' }
  | { kind: 'receipt' }
  | { kind: 'shared_in' }
  | { kind: 'portal_session' }
  | { kind: 'push_device' }
  | { kind: 'passkey' }
  | { kind: 'accountant_grant' }
  | { kind: 'issued_document' }
  /** `source`: only an answer given there. */
  | { kind: 'consent'; consentId: string; source?: ConsentSource };

export type GoalRule =
  /** From the product's data: the same for a held-out person, so the holdout rate is comparable. */
  | { id: string; comparable: true; fact: (entry: MomentEntry) => GoalFact }
  /** From the person's own answer on the moment (only a device knows): there is no holdout counterpart. */
  | { id: string; comparable: false; ledger: 'accepted' | 'opened' };

const fact = (id: string, make: (entry: MomentEntry) => GoalFact): [string, GoalRule] => [id, { id, comparable: true, fact: make }];
const ledger = (id: string, how: 'accepted' | 'opened'): [string, GoalRule] => [id, { id, comparable: false, ledger: how }];

/** One rule per goal id the catalog uses. A catalog test fails on a goal with no rule here. */
export const GOAL_RULES: Readonly<Record<string, GoalRule>> = Object.fromEntries([
  fact('receipt_scanned', () => ({ kind: 'receipt' })),
  fact('expense_shared_in', () => ({ kind: 'shared_in' })),
  fact('portal_signed_in', () => ({ kind: 'portal_session' })),
  fact('push_enabled', () => ({ kind: 'push_device' })),
  fact('passkey_added', () => ({ kind: 'passkey' })),
  fact('accountant_invited', () => ({ kind: 'accountant_grant' })),
  fact('document_issued', () => ({ kind: 'issued_document' })),
  fact('entry_logged', () => ({ kind: 'entry' })),
  fact('consent_answered', (entry) => ({ kind: 'consent', consentId: entry.source.kind === 'consent' ? entry.source.consentId : '' })),
  // MUT-2381: a yes to the ask itself; the ask's no records nothing, and a change from Settings is not the ask's doing.
  fact('marketing_email_on', () => ({ kind: 'consent', consentId: MARKETING_EMAIL_ID, source: 'signup_ask' })),
  // Only the phone knows these, or the answer is the act (the rhythm and the check-in are set by accepting).
  ledger('rhythm_set', 'accepted'),
  ledger('checkin_on', 'accepted'),
  // MUT-1647: AI reading turned on from one of the three asks (the yes is the act).
  ledger('receipt_ai_on', 'accepted'),
  ledger('app_lock_on', 'accepted'),
  ledger('moment_accepted', 'accepted'),
  ledger('moment_opened', 'opened'),
]);

export const goalRuleOf = (entry: MomentEntry): GoalRule | null => (entry.goal ? (GOAL_RULES[entry.goal] ?? null) : null);
export const goalWindowDaysOf = (entry: MomentEntry): number => entry.goalWindowDays ?? DEFAULT_GOAL_WINDOW_DAYS;

export type CohortGroup = 'shown' | 'holdout';
export interface GoalCohort {
  userId: string;
  momentId: string;
  group: CohortGroup;
  /** The first exposure (or would-have-been exposure): the window opens here. */
  start: Date;
  channel: MomentEventRecord['channel'];
  profileId: string | null;
}

/** The first exposure per person, moment and group, from ledger rows (any order) no older than `since`. */
export function cohortsOf(rows: readonly MomentEventRecord[], since: Date): GoalCohort[] {
  const first = new Map<string, GoalCohort>();
  for (const row of rows) {
    if (row.at.getTime() <= since.getTime()) continue;
    let group: CohortGroup | null = null;
    if (row.kind === 'shown' || row.kind === 'sent') group = 'shown';
    else if (row.kind === 'suppressed' && row.meta?.['reason'] === 'holdout') group = 'holdout';
    if (!group) continue;
    const key = `${row.userId}\n${row.momentId}\n${group}`;
    const existing = first.get(key);
    if (!existing || row.at.getTime() < existing.start.getTime()) first.set(key, { userId: row.userId, momentId: row.momentId, group, start: row.at, channel: row.channel, profileId: row.profileId });
  }
  return [...first.values()];
}

const COHORT_KINDS: readonly MomentEventKind[] = ['shown', 'sent', 'suppressed', 'answered', 'opened'];

export interface GoalRunResult {
  cohorts: number;
  /** Cohorts that reached the goal in their window. */
  reached: number;
  /** `goal` rows taken in now; the rest were already there. */
  written: number;
  perMoment: Record<string, { cohorts: number; reached: number }>;
}

/**
 * The nightly run. Idempotent: a goal row's id is (person, moment, group), so a second run, or a retry, writes nothing new.
 * A window still open is checked again the next night (a goal reached later is written then).
 */
export async function runGoals(input: { store: Pick<LedgerStore, 'moments' | 'goalFacts'>; now: Date; catalog?: MomentsCatalog }): Promise<GoalRunResult> {
  const catalog = input.catalog ?? MOMENTS_CATALOG;
  const { store, now } = input;
  const since = new Date(now.getTime() - GOAL_LOOKBACK_DAYS * DAY_MS);
  const rows = await store.moments.rowsSince(since, COHORT_KINDS);
  const cohorts = cohortsOf(rows, since);
  const result: GoalRunResult = { cohorts: 0, reached: 0, written: 0, perMoment: {} };
  const goalRows: MomentEventRecord[] = [];

  for (const entry of catalog.moments) {
    const rule = goalRuleOf(entry);
    const mine = cohorts.filter((c) => c.momentId === entry.id && (rule?.comparable || c.group === 'shown'));
    if (!rule || mine.length === 0) continue;
    const windowMs = goalWindowDaysOf(entry) * DAY_MS;
    const reachedAt = new Map<GoalCohort, Date>();

    if (rule.comparable) {
      const from = new Date(Math.min(...mine.map((c) => c.start.getTime())));
      const to = new Date(Math.min(now.getTime(), Math.max(...mine.map((c) => c.start.getTime())) + windowMs));
      const times = await store.goalFacts.times(rule.fact(entry), [...new Set(mine.map((c) => c.userId))], from, to);
      const byUser = new Map<string, number[]>();
      for (const t of times) byUser.set(t.userId, [...(byUser.get(t.userId) ?? []), t.at.getTime()]);
      for (const c of mine) {
        const hit = (byUser.get(c.userId) ?? []).filter((t) => t >= c.start.getTime() && t <= c.start.getTime() + windowMs && t <= now.getTime()).sort((a, b) => a - b)[0];
        if (hit !== undefined) reachedAt.set(c, new Date(hit));
      }
    } else {
      const kind: MomentEventKind = rule.ledger === 'opened' ? 'opened' : 'answered';
      for (const c of mine) {
        const hit = rows
          .filter((r) => r.userId === c.userId && r.momentId === entry.id && r.kind === kind && (kind === 'opened' || r.answer === 'accept') && r.at.getTime() >= c.start.getTime() && r.at.getTime() <= c.start.getTime() + windowMs)
          .map((r) => r.at.getTime())
          .sort((a, b) => a - b)[0];
        if (hit !== undefined) reachedAt.set(c, new Date(hit));
      }
    }

    result.cohorts += mine.length;
    result.reached += reachedAt.size;
    result.perMoment[entry.id] = { cohorts: mine.length, reached: reachedAt.size };
    for (const [c, achievedAt] of reachedAt) {
      goalRows.push(
        ledgerRow({
          userId: c.userId,
          entry,
          kind: 'goal',
          channel: c.channel,
          at: c.start,
          clientEventId: serverEventId('goal', c.userId, entry.id, c.group),
          profileId: c.profileId,
          meta: { group: c.group, goal: rule.id, achievedAt: achievedAt.toISOString() },
        }),
      );
    }
  }

  for (let i = 0; i < goalRows.length; i += WRITE_BATCH) result.written += (await store.moments.record(goalRows.slice(i, i + WRITE_BATCH))).accepted.length;
  return result;
}
