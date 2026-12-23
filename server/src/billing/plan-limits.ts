import { giftUntil } from '../usage/gift.js';
import { usageMonthOf } from '../usage/month.js';
import { PLAN_LIMITS, type AccountantLimitsPlan, type FreePlanName, type PlanLimits, type PlanName } from './plans.js';

/**
 * MUT-950 (epic MUT-949): plan limits as data. The numbers of PLAN_LIMITS are the fallback; stored change rows, with
 * the instant each takes effect, override them. Pure: the repository reads the rows, the resolver caches them, this
 * decides. Increases take effect at once; decreases on the first instant of the next Asia/Jerusalem month, so nobody's
 * allowance shrinks under a meter that is already running.
 */

/** MUT-959: `accountant` is last, so the "never lower up the plans" rule holds it at least at Firm. */
export type LimitedPlan = PlanName | FreePlanName | AccountantLimitsPlan;
export const LIMITED_PLANS = ['starter', 'solo', 'business', 'firm', 'accountant'] as const satisfies readonly LimitedPlan[];
/** MUT-959: the plans the website lists (GET /v1/plans): every limited plan but the Accountant plan, which is offered only to approved accountants. */
export const PUBLIC_PLANS = ['starter', 'solo', 'business', 'firm'] as const satisfies readonly LimitedPlan[];
export type LimitField = keyof PlanLimits;
export const LIMIT_FIELDS = ['businesses', 'partners', 'documentsPerMonth', 'scansPerMonth', 'aiReadsPerMonth', 'aiReadsPerWeek', 'emailReceiptsPerMonth', 'accountantMessagesPerMonth', 'documentSmsPerMonth', 'members', 'employees', 'savedItemsMax', 'budgetLinesMax', 'budgetYears'] as const satisfies readonly LimitField[];

/** A sanity ceiling on any one limit. */
export const LIMIT_MAX = 1_000_000;

export type LimitsTable = Readonly<Record<LimitedPlan, Readonly<PlanLimits>>>;

/** One stored change. Append-only; `cancelledAt` marks a pending change that a later one replaced. */
export interface PlanLimitRow {
  id: string;
  plan: LimitedPlan;
  field: LimitField;
  value: number;
  previousValue: number;
  effectiveFrom: Date;
  createdAt: Date;
  createdBy: string;
  batchId: string;
  cancelledAt: Date | null;
}

export interface NewPlanLimitChange {
  plan: LimitedPlan;
  field: LimitField;
  value: number;
  previousValue: number;
  effectiveFrom: Date;
}

export interface ScheduledChange {
  plan: LimitedPlan;
  field: LimitField;
  value: number;
  effectiveFrom: Date;
}

const live = (rows: readonly PlanLimitRow[]) => rows.filter((r) => r.cancelledAt === null);

/** Live rows not in force yet, soonest first (the last one of a plan and field is where it ends up). */
function scheduledRows(rows: readonly PlanLimitRow[], at: Date): PlanLimitRow[] {
  return live(rows)
    .filter((r) => r.effectiveFrom.getTime() > at.getTime())
    .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
}

/** Rows in force at `at`, latest first: by effective instant, then by creation. */
function inForce(rows: readonly PlanLimitRow[], at: Date, plan: LimitedPlan, field: LimitField): PlanLimitRow[] {
  return live(rows)
    .filter((r) => r.plan === plan && r.field === field && r.effectiveFrom.getTime() <= at.getTime())
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime() || b.createdAt.getTime() - a.createdAt.getTime());
}

function build(valueOf: (plan: LimitedPlan, field: LimitField) => number): LimitsTable {
  const table = {} as Record<LimitedPlan, PlanLimits>;
  for (const plan of LIMITED_PLANS) {
    table[plan] = {
      businesses: valueOf(plan, 'businesses'),
      partners: valueOf(plan, 'partners'),
      documentsPerMonth: valueOf(plan, 'documentsPerMonth'),
      scansPerMonth: valueOf(plan, 'scansPerMonth'),
      aiReadsPerMonth: valueOf(plan, 'aiReadsPerMonth'),
      aiReadsPerWeek: valueOf(plan, 'aiReadsPerWeek'),
      employees: valueOf(plan, 'employees'),
      savedItemsMax: valueOf(plan, 'savedItemsMax'),
      budgetLinesMax: valueOf(plan, 'budgetLinesMax'),
      budgetYears: valueOf(plan, 'budgetYears'),
      members: valueOf(plan, 'members'),
      emailReceiptsPerMonth: valueOf(plan, 'emailReceiptsPerMonth'),
      accountantMessagesPerMonth: valueOf(plan, 'accountantMessagesPerMonth'),
      documentSmsPerMonth: valueOf(plan, 'documentSmsPerMonth'),
    };
  }
  return table;
}

/** Every plan's limits at `at`: the stored value in force, else the code value. */
export function limitsAt(rows: readonly PlanLimitRow[], at: Date): LimitsTable {
  return build((plan, field) => inForce(rows, at, plan, field)[0]?.value ?? PLAN_LIMITS[plan][field]);
}

/** The highest value each limit ever had in force by `at` (never below the code value): what enforcement locks against. */
export function highWaterOf(rows: readonly PlanLimitRow[], at: Date): LimitsTable {
  return build((plan, field) => Math.max(PLAN_LIMITS[plan][field], ...inForce(rows, at, plan, field).map((r) => r.value)));
}

/** Live changes that are announced but not in force yet, soonest first. */
export function scheduledAfter(rows: readonly PlanLimitRow[], at: Date): ScheduledChange[] {
  return scheduledRows(rows, at).map(({ plan, field, value, effectiveFrom }) => ({ plan, field, value, effectiveFrom }));
}

/** The table the operator will have once everything announced has taken effect: what the console shows, and edits. */
export function endStateAt(rows: readonly PlanLimitRow[], at: Date): LimitsTable {
  const inForceNow = limitsAt(rows, at);
  const announced = scheduledAfter(rows, at);
  return build((plan, field) => announced.filter((s) => s.plan === plan && s.field === field).at(-1)?.value ?? inForceNow[plan][field]);
}

/** Only the plans and fields named in a patch. */
export type PlanLimitsPatch = { [P in LimitedPlan]?: { [F in LimitField]?: number | undefined } | undefined };

/** `table` with a patch laid over it (a new table; neither input changes). */
export function applyPatch(table: LimitsTable, patch: PlanLimitsPatch): LimitsTable {
  return build((plan, field) => patch[plan]?.[field] ?? table[plan][field]);
}

export interface LimitProblem {
  plan: LimitedPlan;
  field: LimitField;
  reason: 'range' | 'order' | 'starter-partners' | 'ai-week-over-month' | 'starter-email-receipts';
}

const MIN_OF: Readonly<Record<LimitField, number>> = { businesses: 1, partners: 0, documentsPerMonth: 1, scansPerMonth: 1, aiReadsPerMonth: 0, aiReadsPerWeek: 0, emailReceiptsPerMonth: 0, accountantMessagesPerMonth: 0, documentSmsPerMonth: 0, members: 0, employees: 0, savedItemsMax: 0, budgetLinesMax: 0, budgetYears: 0 };

/**
 * The rules a table must hold: whole numbers in range, each field non-decreasing up the plans, Starter with no
 * partners, and on every plan a week's AI reads never above the month's (MUT-1647: Starter reads now, 3 a week; the
 * MUT-1013 rule that kept Starter at 0 is gone).
 */
export function validateTable(table: LimitsTable): LimitProblem[] {
  const problems: LimitProblem[] = [];
  for (const field of LIMIT_FIELDS) {
    LIMITED_PLANS.forEach((plan, i) => {
      const value = table[plan][field];
      if (!Number.isInteger(value) || value < MIN_OF[field] || value > LIMIT_MAX) problems.push({ plan, field, reason: 'range' });
      const below = i > 0 ? table[LIMITED_PLANS[i - 1]!][field] : null;
      if (below !== null && value < below) problems.push({ plan, field, reason: 'order' });
    });
  }
  if (table.starter.partners !== 0) problems.push({ plan: 'starter', field: 'partners', reason: 'starter-partners' });
  for (const plan of LIMITED_PLANS) {
    if (table[plan].aiReadsPerWeek > table[plan].aiReadsPerMonth) problems.push({ plan, field: 'aiReadsPerWeek', reason: 'ai-week-over-month' });
  }
  // MUT-1072 (Basel, 2026-12-02): Starter gets the settings row and See plans, never emailed receipts.
  if (table.starter.emailReceiptsPerMonth !== 0) problems.push({ plan: 'starter', field: 'emailReceiptsPerMonth', reason: 'starter-email-receipts' });
  return problems;
}

export class PlanLimitsInvalid extends Error {
  constructor(readonly problems: readonly LimitProblem[]) {
    super(`Plan limits are invalid: ${problems.map((p) => `${p.plan}.${p.field} (${p.reason})`).join(', ')}`);
    this.name = 'PlanLimitsInvalid';
  }
}

export interface PlanLimitChange {
  changes: NewPlanLimitChange[];
  /** Pending (not yet effective) rows of these plan and field that the change replaces. */
  cancel: { plan: LimitedPlan; field: LimitField }[];
}

/**
 * What a proposed table means at `now`, per field: a value above the one in force is written effective now, below it
 * effective on the first instant of next month, equal writes nothing (but cancels a pending decrease it returns from).
 * A new change replaces the field's pending ones. Throws PlanLimitsInvalid unless the table is valid now and at every
 * later instant a change takes effect.
 */
export function planLimitChange(rows: readonly PlanLimitRow[], proposed: LimitsTable, now: Date): PlanLimitChange {
  const current = limitsAt(rows, now);
  const nextMonth = giftUntil(usageMonthOf(now));
  const pending = scheduledRows(rows, now);
  const changes: NewPlanLimitChange[] = [];
  const cancel: PlanLimitChange['cancel'] = [];
  for (const plan of LIMITED_PLANS) {
    for (const field of LIMIT_FIELDS) {
      const value = proposed[plan][field];
      const previousValue = current[plan][field];
      const scheduled = pending.filter((r) => r.plan === plan && r.field === field);
      // The end state the console shows: the last announced value, else the one in force. Proposing it changes nothing.
      const target = scheduled.length > 0 ? scheduled[scheduled.length - 1]!.value : previousValue;
      if (value === target) continue;
      if (scheduled.length > 0) cancel.push({ plan, field });
      if (value !== previousValue) changes.push({ plan, field, value, previousValue, effectiveFrom: value > previousValue ? now : nextMonth });
    }
  }
  const after: PlanLimitRow[] = [
    ...live(rows).filter((r) => !cancel.some((c) => c.plan === r.plan && c.field === r.field && r.effectiveFrom.getTime() > now.getTime())),
    ...changes.map((c, i): PlanLimitRow => ({ ...c, id: `new-${i}`, createdAt: now, createdBy: '', batchId: '', cancelledAt: null })),
  ];
  const later = [...new Set(scheduledRows(after, now).map((r) => r.effectiveFrom.getTime()))].map((t) => new Date(t));
  const instants = [now, ...later];
  const problems = instants.flatMap((at) => validateTable(limitsAt(after, at)));
  if (problems.length > 0) throw new PlanLimitsInvalid(dedupe(problems));
  return { changes, cancel };
}

export interface PlanNotice {
  field: LimitField;
  from: number;
  to: number;
  direction: 'increase' | 'decrease';
  /** When it takes (or took) effect: now for an increase, the first of next month for a decrease. */
  effectiveFrom: Date;
  announcedAt: Date;
}

/**
 * The changes to the person's own plan announced after their "seen" cursor, oldest first: an increase is a
 * congratulation, a decrease a notice. Pure; the cursor (`seenAt`) is what makes each show once.
 */
export function noticesOf(rows: readonly PlanLimitRow[], plan: LimitedPlan | null, seenAt: Date, now: Date): PlanNotice[] {
  if (plan === null) return [];
  return live(rows)
    .filter((r) => r.plan === plan && r.value !== r.previousValue && r.createdAt.getTime() > seenAt.getTime() && r.createdAt.getTime() <= now.getTime())
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || LIMIT_FIELDS.indexOf(a.field) - LIMIT_FIELDS.indexOf(b.field))
    .map((r) => ({ field: r.field, from: r.previousValue, to: r.value, direction: r.value > r.previousValue ? ('increase' as const) : ('decrease' as const), effectiveFrom: r.effectiveFrom, announcedAt: r.createdAt }));
}

function dedupe(problems: readonly LimitProblem[]): LimitProblem[] {
  const seen = new Set<string>();
  return problems.filter((p) => {
    const key = `${p.plan}.${p.field}.${p.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
