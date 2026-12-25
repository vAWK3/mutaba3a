import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { useT } from '../../lib/i18n/core';
import { trackGoal } from '../analytics/goalAnalytics';
import { ApiError, api, type Schemas } from '../api/client';
import { useToast } from '../components/Toast';
import { formatMonthName } from '../format/dates';
import { useLanguage } from '../../lib/i18n/core';
import { minorToDecimal } from '../format/currencies';
import { profileKey } from '../session/me';
import { createAttemptKey } from './attemptKey';
import { minorOf, monthEnd, monthNumber, type Goal } from './goalRules';

/** MUT-2461: You's goals. The figures of one goal depend on the others and on the month, so every write reads them all again. */
const goalsKey = (profileId: string, ...rest: string[]) => profileKey(profileId, 'savings-goals', ...rest);
const refresh = (client: QueryClient, profileId: string) => client.invalidateQueries({ queryKey: goalsKey(profileId) });

/** Goals whose delete waits for its Undo to go; they are off the page meanwhile. */
const useHeld = create<{ ids: readonly string[] }>(() => ({ ids: [] }));
export const resetHeldGoals = () => useHeld.setState({ ids: [] });

export function useGoals(profileId: string, enabled = true) {
  const held = useHeld((s) => s.ids);
  const query = useQuery({ queryKey: goalsKey(profileId, 'list'), queryFn: ({ signal }) => api.savingsGoals(profileId, signal), enabled });
  const data = useMemo(() => query.data && { ...query.data, goals: query.data.goals.filter((g) => !held.includes(g.id)) }, [query.data, held]);
  return { ...query, data };
}

/** This month's figures on You's Home, in one reading of their own: asked for on Show, and never kept while hidden (ADR-641). */
export const monthFiguresKey = (profileId: string, month: string) => profileKey(profileId, 'savings-month', month);

export const useGoal = (profileId: string, goalId: string) => useQuery({ queryKey: goalsKey(profileId, 'one', goalId), queryFn: ({ signal }) => api.savingsGoal(profileId, goalId, signal) });

/** A 409 or 404 says the page is out of date: read again. */
const outOfDate = (error: unknown) => error instanceof ApiError && (error.status === 409 || error.status === 404);
const reasonOf = (error: unknown): string | null => (error instanceof ApiError && error.details && typeof error.details === 'object' ? String((error.details as { reason?: unknown }).reason ?? '') || null : null);

type NewEntry = Schemas['NewSavingsGoalEntry'];

/**
 * What a person does to their goals. One thing at a time: a second press while one is on its way does nothing, and a
 * retry of the same thing carries the same key. Each answers whether it was saved, and says why when it wasn't.
 */
export function useGoalActions(profileId: string, today: string) {
  const client = useQueryClient();
  const toast = useToast();
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [attempt] = useState(createAttemptKey);

  const run = async <T>(what: unknown, send: (key: string) => Promise<T>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    try {
      const done = await send(attempt.keyFor(what));
      attempt.succeeded();
      await refresh(client, profileId);
      return done;
    } catch (error) {
      if (outOfDate(error)) {
        attempt.succeeded();
        void refresh(client, profileId);
      }
      toast(messageOf(error));
      return null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const messageOf = (error: unknown): string => {
    switch (reasonOf(error)) {
      case 'MONTH_DONE':
        return t('hosted.goals.errors.monthDone', { month: formatMonthName(today, language) });
      case 'SAVED_BELOW_ZERO':
        return t('hosted.goals.errors.belowZero');
      case 'EXPENSE_LINKED':
        return t('hosted.goals.errors.linked');
      case 'DATE_PAST':
        return t('hosted.goals.errors.datePast');
      case 'PLAN_TOO_LONG':
        return t('hosted.goals.errors.tooLong');
    }
    return t(outOfDate(error) ? 'hosted.goals.errors.changed' : 'hosted.goals.errors.notSaved');
  };

  const undoEntry = (goal: Goal, entryId: string) => run(['undo', entryId], (key) => api.deleteSavingsGoalEntry(profileId, goal.id, entryId, key));
  const enter = async (goal: Goal, body: NewEntry) => {
    const done = await run([goal.id, body], (key) => api.addSavingsGoalEntry(profileId, goal.id, body, key));
    if (done && done.goal.state === 'REACHED' && goal.state !== 'REACHED') trackGoal('goal_reached', goal.kind);
    return done;
  };
  const patch = (goal: Goal, body: Schemas['SavingsGoalPatch']) => run([goal.id, goal.version, body], (key) => api.updateSavingsGoal(profileId, goal.id, goal.version, body, key));
  const money = (goal: Goal, minor: number) => ({ amount: minorToDecimal(minor, goal.currency), currency: goal.currency });

  return {
    busy,
    patch,
    create: (body: Schemas['NewSavingsGoal']) => run(body, (key) => api.createSavingsGoal(profileId, body, key)),
    /** The month's amount, as suggested or another. */
    setMonth: async (goal: Goal, minor: number) => {
      const asked = goal.thisMonth.suggested === null ? null : minorOf(goal.thisMonth.suggested, goal.currency);
      const done = await enter(goal, { kind: 'MONTH', ...money(goal, minor), occurredOn: today });
      if (done) trackGoal(minor === asked ? 'goal_month_confirmed' : 'goal_month_changed', goal.kind);
      return done;
    },
    skipMonth: async (goal: Goal) => {
      const done = await enter(goal, { kind: 'SKIP', occurredOn: today });
      if (done) trackGoal('goal_month_skipped', goal.kind);
      return done;
    },
    /** Takes back the month's answer, the amount or the skip. */
    undoMonth: (goal: Goal) =>
      run(['undo-month', goal.id, goal.version], async (key) => {
        const { entries } = await api.savingsGoal(profileId, goal.id);
        const answer = entries.find((e) => (e.kind === 'MONTH' || e.kind === 'SKIP') && e.occurredOn.slice(0, 7) === today.slice(0, 7));
        if (answer) await api.deleteSavingsGoalEntry(profileId, goal.id, answer.id, key);
        return true;
      }),
    undoEntry,
    addMoney: (goal: Goal, minor: number) => enter(goal, { kind: 'ADD', ...money(goal, minor), occurredOn: today }),
    takeOut: async (goal: Goal, minor: number) => {
      const done = await enter(goal, { kind: 'TAKE_OUT', ...money(goal, minor), occurredOn: today });
      if (done) trackGoal('goal_money_taken_out', goal.kind);
      return done;
    },
    /** The month that closed is answered for: the plan carries on as it is now. */
    passClosedMonth: async (goal: Goal, asIs: boolean) => {
      const done = await enter(goal, { kind: 'SKIP', occurredOn: monthEnd(monthNumber(today) - 1) });
      if (done && asIs) trackGoal('goal_month_skipped', goal.kind);
      return done;
    },
    buy: (goal: Goal, expenseId: string) => run(['buy', goal.id, goal.version, expenseId], (key) => api.buySavingsGoal(profileId, goal.id, goal.version, expenseId, key)),
    reopen: (goal: Goal) => (goal.bought ? run(['unbuy', goal.id, goal.version], (key) => api.unbuySavingsGoal(profileId, goal.id, goal.version, key)) : patch(goal, { state: 'ACTIVE' })),
  };
}
export type GoalActions = ReturnType<typeof useGoalActions>;

interface HeldGoal {
  profileId: string;
  goal: Goal;
  key: string;
}
const holds = new Map<string, HeldGoal>();
const sendAll = () => {
  for (const { profileId, goal, key } of holds.values()) void api.deleteSavingsGoal(profileId, goal.id, goal.version, key, true).catch(() => {});
  holds.clear();
};

/** Deleting is for good on the server, so it goes only when its Undo has: with the message, or as the tab closes. */
export function useDeleteGoal(profileId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const t = useT();
  const show = (id: string) => useHeld.setState((s) => ({ ids: s.ids.filter((i) => i !== id) }));
  return (goal: Goal) => {
    window.addEventListener('pagehide', sendAll);
    holds.set(goal.id, { profileId, goal, key: crypto.randomUUID() });
    useHeld.setState((s) => ({ ids: [...s.ids, goal.id] }));
    toast(t('hosted.goals.deleted'), {
      tone: 'info',
      action: {
        label: t('hosted.moneyPages.undo'),
        onAction: () => {
          holds.delete(goal.id);
          show(goal.id);
        },
      },
      onClose: () => {
        const hold = holds.get(goal.id);
        if (!hold) return;
        holds.delete(goal.id);
        api.deleteSavingsGoal(profileId, goal.id, goal.version, hold.key).then(
          async () => {
            await refresh(client, profileId);
            show(goal.id);
          },
          () => {
            show(goal.id);
            void refresh(client, profileId);
            toast(t('hosted.goals.errors.notDeleted'));
          },
        );
      },
    });
  };
}
