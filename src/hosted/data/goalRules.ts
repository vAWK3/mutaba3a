import type { Currency, Schemas } from '../api/client';
import { minorToDecimal } from '../format/currencies';
import { currencyExponent, parseAmountInput } from '../../lib/utils';

/**
 * MUT-2461 (ADR-776): what the Goals page works out by itself: What if, the form's preview and the ways on after a missed
 * month. The server's rule (`server/src/savings-goals/plan.ts`) stays the truth for everything stored; the tests run both
 * on the same cases. Months are numbers so they can be counted (January 2027 is 24324). The month a goal is due in doesn't
 * save for it, the current one does.
 */
export type Goal = Schemas['SavingsGoal'];
export type GoalEntry = Schemas['SavingsGoalEntry'];
export type GoalKind = Goal['kind'];
export const GOAL_KINDS: readonly GoalKind[] = ['TRIP', 'CAR', 'HOME', 'CUSHION', 'WEDDING', 'OTHER'];
/** The kind as the pictures, the words and the events name it. */
export const kindKey = (kind: GoalKind) => kind.toLowerCase() as Lowercase<GoalKind>;
export const GOAL_NAME_MAX = 80;

const MAX_PLAN_MONTHS = 1200;

export const monthNumber = (day: string): number => {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
export const monthText = (month: number): string => `${String(Math.floor(month / 12)).padStart(4, '0')}-${String((month % 12) + 1).padStart(2, '0')}`;
export const monthEnd = (month: number): string => new Date(Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0)).toISOString().slice(0, 10);

export const minorOf = (amount: string, currency: Currency): number => {
  return parseAmountInput(amount, { currency }) ?? 0;
};
/** A typed amount above zero (or zero where that is an answer), else null. */
export const typedMinor = (text: string, currency: Currency, zero = false): number | null => {
  const minor = parseAmountInput(text, { currency });
  return minor === null || minor < 0 || (minor === 0 && !zero) ? null : minor;
};

const ceilDiv = (a: number, b: number) => Math.ceil(a / b);
/** A suggested amount is rounded up to ten whole units of its currency. */
export const stepOf = (currency: Currency): number => 10 * 10 ** currencyExponent(currency);
const monthlyFor = (toGo: number, months: number, currency: Currency) => {
  const step = stepOf(currency);
  return Math.min(ceilDiv(ceilDiv(toGo, months), step) * step, toGo);
};
export const percentOf = (saved: number, target: number): number => (saved >= target ? 100 : Math.max(0, Math.min(99, Math.round((saved / target) * 100))));

/** What a person chose: an amount, and a day or a monthly amount (the other follows), or neither. */
export interface GoalAim {
  currency: Currency;
  targetMinor: number;
  /** Saved when the month began. */
  savedMinor: number;
  targetDate: string | null;
  monthlyMinor: number | null;
}
export interface GoalSchedule {
  monthlyMinor: number;
  months: number;
  finishMonth: number;
}

export function scheduleOf(aim: GoalAim, month: number): GoalSchedule | null {
  const toGo = aim.targetMinor - aim.savedMinor;
  if (toGo <= 0) return null;
  if (aim.targetDate) {
    const due = monthNumber(aim.targetDate);
    const months = Math.max(1, due - month);
    return { monthlyMinor: monthlyFor(toGo, months, aim.currency), months, finishMonth: due };
  }
  if (!aim.monthlyMinor) return null;
  const months = ceilDiv(toGo, aim.monthlyMinor);
  return { monthlyMinor: Math.min(aim.monthlyMinor, toGo), months, finishMonth: month + months };
}

/** The server takes no plan over a hundred years. */
export const aimFits = (aim: GoalAim): boolean => aim.targetMinor > 0 && (aim.monthlyMinor === null || Math.floor(aim.targetMinor / aim.monthlyMinor) <= MAX_PLAN_MONTHS);

export const aimOf = (goal: Goal): GoalAim => ({
  currency: goal.currency,
  targetMinor: minorOf(goal.amount, goal.currency),
  savedMinor: minorOf(goal.saved, goal.currency) - minorOf(goal.thisMonth.setAside, goal.currency),
  targetDate: goal.targetDate,
  monthlyMinor: goal.monthly === null ? null : minorOf(goal.monthly, goal.currency),
});

/** One way on after a month that closed with nothing set aside. `patch` is empty where the plan moved by itself already. */
export interface WayOn {
  key: 'more' | 'later' | 'smaller';
  amountMinor: number;
  plan: GoalSchedule;
  patch: Schemas['SavingsGoalPatch'];
}

/**
 * The ways on when a goal is behind: a little more each month, a later month, a smaller goal. The plan itself has moved
 * already: a day asks for more a month, a monthly amount ends later. The same rule as the phone's (`goal_plan.dart`).
 */
export function waysOn(goal: Goal, month: number): WayOn[] {
  const aim = aimOf(goal);
  const plan = scheduleOf(aim, month);
  if (!plan || !goal.plan) return [];
  const behind = minorOf(goal.plan.behind, goal.currency);
  const toGo = aim.targetMinor - aim.savedMinor;
  const onLine = toGo - behind;
  const ways: WayOn[] = [];
  const way = (key: WayOn['key'], next: GoalAim, patch: WayOn['patch']) => {
    const then = scheduleOf(next, month);
    if (then) ways.push({ key, amountMinor: next.targetMinor, plan: then, patch });
  };
  if (aim.targetDate) {
    way('more', aim, {});
    if (onLine > 0) {
      const before = monthlyFor(onLine, plan.months, aim.currency);
      let months = plan.months + 1;
      while (months <= MAX_PLAN_MONTHS && monthlyFor(toGo, months, aim.currency) > before) months++;
      const targetDate = monthEnd(month + months);
      if (months <= MAX_PLAN_MONTHS) way('later', { ...aim, targetDate }, { targetDate });
    }
  } else {
    // The month it would have ended in, had nothing been missed
    const months = onLine <= 0 ? 0 : ceilDiv(onLine, plan.monthlyMinor);
    if (months >= 1 && months < plan.months) {
      const monthlyMinor = monthlyFor(toGo, months, aim.currency);
      way('more', { ...aim, monthlyMinor }, { monthly: minorToDecimal(monthlyMinor, aim.currency) });
    }
    way('later', aim, {});
  }
  const less = aim.targetMinor - behind;
  if (less > minorOf(goal.saved, goal.currency)) way('smaller', { ...aim, targetMinor: less }, { amount: minorToDecimal(less, aim.currency) });
  return ways;
}

/** Asked every three months while a goal holds money it hasn't reached with. */
export function asksStillSetAside(goal: Goal, today: string): boolean {
  if (goal.state === 'CLOSED' || goal.state === 'REACHED' || minorOf(goal.saved, goal.currency) <= 0) return false;
  const last = goal.stillSetAsideOn ?? goal.createdAt.slice(0, 10);
  const due = new Date(`${last}T00:00:00Z`);
  due.setUTCMonth(due.getUTCMonth() + 3);
  return today >= due.toISOString().slice(0, 10);
}

/** The months from the one a goal was made in to the one that filled it. */
export function monthsTaken(goal: Goal, entries: readonly GoalEntry[], month: number): number {
  const last = entries.find((e) => !e.amount.startsWith('-') && e.kind !== 'SKIP');
  return Math.max(1, (last ? monthNumber(last.occurredOn) : month) - monthNumber(goal.createdAt) + 1);
}

export const openGoals = (goals: readonly Goal[]): Goal[] => goals.filter((g) => g.state !== 'CLOSED');
/** Goals money can be set aside for now. */
export const savingGoals = (goals: readonly Goal[]): Goal[] => goals.filter((g) => g.state === 'ACTIVE');
/** The month still asks for its amount. */
export const asksThisMonth = (goal: Goal): boolean =>
  goal.state === 'ACTIVE' && goal.plan !== null && !goal.thisMonth.done && !goal.thisMonth.skipped && goal.thisMonth.suggested !== null && minorOf(goal.plan.monthly, goal.currency) > minorOf(goal.thisMonth.setAside, goal.currency);
