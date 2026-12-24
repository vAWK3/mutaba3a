import { MOMENTS_CATALOG, momentEntry, type MomentClass, type MomentEntry, type MomentsCatalog } from './catalog.js';

/**
 * MUT-1224 (ADR-442): the attention budget, pure. One person, a rolling 7 days (no Sunday cliff), read from the
 * `moment_events` ledger, so a moment shown on the portal counts on the phone and the other way round.
 *
 *   in-app  (interrupting `shown` on phone or portal)  MOMENTS_INAPP_PER_WEEK (2), MOMENTS_INAPP_PER_DAY (1)
 *   push    (`sent` on push_local or push_server)       MOMENTS_PUSH_PER_WEEK (3),  MOMENTS_PUSH_PER_DAY (1)
 *
 * "A day" is the last 24 hours (the same on every device, whatever its zone). What spends:
 *   required      never (bypasses, still recorded)
 *   consent, service, accountant   spend, never refused by the budget; service/accountant still at most the per-day cap,
 *                 consent at most one a 7 days. Accountant spends only while MOMENTS_ACCOUNTANT_SPENDS (default on).
 *   celebration   spends, except inside the save confirmation (catalog `freeInSaveConfirmation`, Basel 2026-12-04); ≤1 a day
 *   discovery     only from what is left, and the Tips level's quota: More 2 a week, Normal 1 a week, Fewer 1 a 14 days,
 *                 Off none; at least 3 days apart
 *   commercial    only from what is left, the same Tips quota (shared with discovery), at most one a 14 days; Off none
 *
 * The same cases run on the phone for its offline allowance (`__tests__/fixtures/budget-cases.json`, MUT-1225 copies it).
 */
export const TIPS_LEVELS = ['more', 'normal', 'fewer', 'off'] as const;
export type TipsLevel = (typeof TIPS_LEVELS)[number];

export const MOMENT_EVENT_KINDS = ['shown', 'answered', 'sent', 'opened', 'goal', 'suppressed'] as const;
export type MomentEventKind = (typeof MOMENT_EVENT_KINDS)[number];
export const MOMENT_CHANNELS = ['phone', 'portal', 'push_local', 'push_server', 'email'] as const;
export type MomentChannel = (typeof MOMENT_CHANNELS)[number];

export interface MomentsBudgetConfig {
  inAppPerWeek: number;
  inAppPerDay: number;
  pushPerWeek: number;
  pushPerDay: number;
  /** MUT-1247 (Basel 2026-12-04): accountant messages spend from the budget (never blocked by it). */
  accountantSpends: boolean;
  /** Tips quota: `count` discovery/commercial moments per `days`. */
  tips: Readonly<Record<TipsLevel, { count: number; days: number }>>;
  /** Days between two discovery moments. */
  discoveryGapDays: number;
  /** Days between two commercial moments. */
  commercialGapDays: number;
}

/** Basel's values, 2026-12-04 (all env: `config.ts` MOMENTS_*). */
export const DEFAULT_MOMENTS_BUDGET: MomentsBudgetConfig = {
  inAppPerWeek: 2,
  inAppPerDay: 1,
  pushPerWeek: 3,
  pushPerDay: 1,
  accountantSpends: true,
  tips: { more: { count: 2, days: 7 }, normal: { count: 1, days: 7 }, fewer: { count: 1, days: 14 }, off: { count: 0, days: 7 } },
  discoveryGapDays: 3,
  commercialGapDays: 14,
};

/** What the budget needs of a ledger row. */
export interface BudgetEvent {
  momentId: string;
  class: MomentClass;
  kind: MomentEventKind;
  channel: MomentChannel;
  interrupting: boolean;
  at: Date;
  /** `placement: 'save_confirmation'` marks a celebration shown inside the save confirmation. */
  meta?: Record<string, unknown> | null;
  /** On `answered` rows: `fewer_like_this` lowers the moment's group; `undo` takes that back. */
  answer?: string | null;
}

const DAY_MS = 86_400_000;
export const BUDGET_WINDOW_DAYS = 7;
/** How far back the arbiter reads: the longest window any rule looks at (Fewer like this, 30 days). */
export const LEDGER_LOOKBACK_DAYS = 30;
/** Plan §1.8: Fewer like this skips the moment's group this many days. */
export const FEWER_LIKE_THIS_DAYS = 30;
/** Plan §1.8: the toast's Undo takes back a Fewer like this given at most this long before it. */
export const UNDO_WINDOW_MS = 10_000;

const IN_APP_CHANNELS: ReadonlySet<MomentChannel> = new Set(['phone', 'portal']);
const PUSH_CHANNELS: ReadonlySet<MomentChannel> = new Set(['push_local', 'push_server']);

function freeInline(event: BudgetEvent, catalog: MomentsCatalog): boolean {
  if (event.meta?.placement !== 'save_confirmation') return false;
  return momentEntry(event.momentId, catalog)?.freeInSaveConfirmation === true;
}

function spendsClass(cls: MomentClass, config: MomentsBudgetConfig): boolean {
  if (cls === 'required') return false;
  if (cls === 'accountant') return config.accountantSpends;
  return true;
}

/** An interrupting moment shown on a screen, which the in-app budget counts. */
export function spendsInApp(event: BudgetEvent, config: MomentsBudgetConfig, catalog: MomentsCatalog = MOMENTS_CATALOG): boolean {
  return event.kind === 'shown' && event.interrupting && IN_APP_CHANNELS.has(event.channel) && spendsClass(event.class, config) && !freeInline(event, catalog);
}

/** A push that went out, which the push budget counts. MUT-2525: not one marked `work` (a colleague is waiting). */
export function spendsPush(event: BudgetEvent, config: MomentsBudgetConfig): boolean {
  return event.kind === 'sent' && PUSH_CHANNELS.has(event.channel) && event.meta?.work !== true && spendsClass(event.class, config);
}

export interface ChannelBudget {
  /** Spent in the last 7 days. */
  week: number;
  /** Spent in the last 24 hours. */
  day: number;
  perWeek: number;
  perDay: number;
  /** What is left now: min(perWeek - week, perDay - day), never below 0. */
  left: number;
}

export interface BudgetState {
  inApp: ChannelBudget;
  push: ChannelBudget;
}

const within = (event: BudgetEvent, now: Date, days: number) => event.at.getTime() > now.getTime() - days * DAY_MS;

/**
 * The totals scaled by MUT-1230's learned multiplier (0.5–1.5), with floors 1/1 and ceilings 3/4; per-day caps stay.
 * Multiplier 1 gives the configured values unchanged.
 */
export function scaledTotals(config: MomentsBudgetConfig, multiplier = 1): { inAppPerWeek: number; pushPerWeek: number } {
  if (multiplier === 1) return { inAppPerWeek: config.inAppPerWeek, pushPerWeek: config.pushPerWeek };
  const m = Math.min(1.5, Math.max(0.5, multiplier));
  return {
    // A total configured to 0 is switched off: learning never turns it back on.
    inAppPerWeek: config.inAppPerWeek === 0 ? 0 : Math.min(3, Math.max(1, Math.round(config.inAppPerWeek * m))),
    pushPerWeek: config.pushPerWeek === 0 ? 0 : Math.min(4, Math.max(1, Math.round(config.pushPerWeek * m))),
  };
}

function channel(spent: readonly BudgetEvent[], now: Date, perWeek: number, perDay: number): ChannelBudget {
  const week = spent.filter((e) => within(e, now, BUDGET_WINDOW_DAYS)).length;
  const day = spent.filter((e) => within(e, now, 1)).length;
  return { week, day, perWeek, perDay, left: Math.max(0, Math.min(perWeek - week, perDay - day)) };
}

/** What the person has spent and has left, on both channels. */
export function budgetLeft(events: readonly BudgetEvent[], config: MomentsBudgetConfig, now: Date, multiplier = 1, catalog: MomentsCatalog = MOMENTS_CATALOG): BudgetState {
  const totals = scaledTotals(config, multiplier);
  return {
    inApp: channel(
      events.filter((e) => spendsInApp(e, config, catalog)),
      now,
      totals.inAppPerWeek,
      config.inAppPerDay,
    ),
    push: channel(
      events.filter((e) => spendsPush(e, config)),
      now,
      totals.pushPerWeek,
      config.pushPerDay,
    ),
  };
}

export type ClassRefusal = 'budget' | 'day_cap' | 'consent_week' | 'celebration_day' | 'tips_off' | 'tips_quota' | 'discovery_gap' | 'commercial_gap' | 'fewer_like_this';

/**
 * The tip groups the person lowered with Fewer like this in the last 30 days, minus the ones an Undo took back (an `undo`
 * on the same moment within 10 seconds of it). Idempotent: a repeated undo changes nothing.
 */
export function loweredGroups(events: readonly BudgetEvent[], now: Date, catalog: MomentsCatalog = MOMENTS_CATALOG): Set<string> {
  const groups = new Set<string>();
  const answered = events.filter((e) => e.kind === 'answered');
  for (const fewer of answered) {
    if (fewer.answer !== 'fewer_like_this' || !within(fewer, now, FEWER_LIKE_THIS_DAYS)) continue;
    const undone = answered.some((u) => u.answer === 'undo' && u.momentId === fewer.momentId && u.at.getTime() >= fewer.at.getTime() && u.at.getTime() - fewer.at.getTime() <= UNDO_WINDOW_MS);
    const group = momentEntry(fewer.momentId, catalog)?.group;
    if (!undone && group) groups.add(group);
  }
  return groups;
}

export interface ClassCheckInput {
  events: readonly BudgetEvent[];
  budget: BudgetState;
  config: MomentsBudgetConfig;
  tipsLevel: TipsLevel;
  now: Date;
  /** Where the client would show it: inside the save confirmation, a celebration spends nothing. */
  placement?: 'save_confirmation' | null;
}

const shownOf = (events: readonly BudgetEvent[], classes: readonly MomentClass[]) => events.filter((e) => e.kind === 'shown' && classes.includes(e.class));
const latest = (events: readonly BudgetEvent[]) => events.reduce<number | null>((max, e) => (max === null || e.at.getTime() > max ? e.at.getTime() : max), null);

/** Whether the class rules let this moment be shown now. Null = yes; otherwise why not. */
export function classRefusal(entry: MomentEntry, input: ClassCheckInput): ClassRefusal | null {
  const { events, budget, config, tipsLevel, now } = input;
  if (!entry.interrupting) return null;
  switch (entry.class) {
    case 'required':
      return null;
    case 'consent':
      return shownOf(events, ['consent']).some((e) => within(e, now, BUDGET_WINDOW_DAYS)) ? 'consent_week' : null;
    case 'service':
    case 'accountant':
      return budget.inApp.day >= budget.inApp.perDay ? 'day_cap' : null;
    case 'celebration': {
      if (shownOf(events, ['celebration']).some((e) => within(e, now, 1))) return 'celebration_day';
      if (input.placement === 'save_confirmation' && entry.freeInSaveConfirmation) return null;
      return budget.inApp.left > 0 ? null : 'budget';
    }
    case 'discovery':
    case 'commercial': {
      const quota = config.tips[tipsLevel];
      if (quota.count <= 0) return 'tips_off';
      if (entry.group && loweredGroups(events, now).has(entry.group)) return 'fewer_like_this';
      if (budget.inApp.left <= 0) return 'budget';
      const tips = shownOf(events, ['discovery', 'commercial']).filter((e) => within(e, now, quota.days));
      if (tips.length >= quota.count) return 'tips_quota';
      const gapDays = entry.class === 'discovery' ? config.discoveryGapDays : config.commercialGapDays;
      const last = latest(shownOf(events, [entry.class]));
      if (last !== null && now.getTime() - last < gapDays * DAY_MS) return entry.class === 'discovery' ? 'discovery_gap' : 'commercial_gap';
      return null;
    }
  }
}

/** The offline allowance (plan §1.5): at most one in-app moment for the next 24 hours, and the pushes left. */
export const ALLOWANCE_HOURS = 24;
export function allowanceOf(budget: BudgetState, now: Date): { inApp: number; push: number; validUntil: string } {
  return { inApp: Math.min(1, budget.inApp.left), push: budget.push.left, validUntil: new Date(now.getTime() + ALLOWANCE_HOURS * 3_600_000).toISOString() };
}
