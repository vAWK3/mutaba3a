import { randomUUID } from 'node:crypto';
import { monthOf } from '../dates.js';
import { applyPatch, inOrder, renumbered, type OrderedWrite } from '../savings-goals/order.js';
import { answersMonth, takesPlaceOf } from '../savings-goals/plan.js';
import type { SavingsGoalEntryRecord, SavingsGoalRecord, SavingsGoalRepository } from './ports.js';

/** MUT-2456: the store's own maps, so the signed-out portal keeps goals on the device (the local snapshot holds them). */
export interface SavingsGoalMaps {
  savingsGoals: Map<string, SavingsGoalRecord>;
  savingsGoalEntries: Map<string, SavingsGoalEntryRecord>;
}

const copyGoal = (g: SavingsGoalRecord): SavingsGoalRecord => ({ ...g, boughtRate: g.boughtRate && { ...g.boughtRate } });
const copyEntry = (e: SavingsGoalEntryRecord): SavingsGoalEntryRecord => ({ ...e, original: e.original && { ...e.original } });

/** `liveExpense`: whether the profile holds this expense, not deleted. */
export function memorySavingsGoals(maps: SavingsGoalMaps, liveExpense: (organizationId: string, id: string) => boolean): SavingsGoalRepository {
  const { savingsGoals: goals, savingsGoalEntries: entries } = maps;
  const of = (organizationId: string) => [...goals.values()].filter((g) => g.organizationId === organizationId);
  const find = (organizationId: string, id: string) => {
    const g = goals.get(id);
    return g?.organizationId === organizationId ? g : null;
  };
  const savedBy = (goalId: string) => [...entries.values()].filter((e) => e.goalId === goalId).reduce((n, e) => n + e.amountMinor, 0n);
  const move = (moved: OrderedWrite['moved']) => {
    for (const { id, position } of moved) goals.set(id, { ...goals.get(id)!, position });
  };
  const write = ({ next, moved }: OrderedWrite) => {
    move(moved);
    goals.set(next.id, next);
    return { kind: 'updated' as const, record: copyGoal(next) };
  };

  return {
    list: async (organizationId) => of(organizationId).sort(inOrder).map(copyGoal),
    getById: async (organizationId, id) => {
      const g = find(organizationId, id);
      return g && copyGoal(g);
    },
    entriesOf: async (organizationId) =>
      [...entries.values()].filter((e) => e.organizationId === organizationId).sort((a, b) => (a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? 1 : -1) : b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))).map(copyEntry),
    create: async (organizationId, goal, at) => {
      const position = of(organizationId).filter((g) => g.status !== 'CLOSED').length;
      const record: SavingsGoalRecord = { id: randomUUID(), organizationId, ...goal, status: 'ACTIVE', position, boughtExpenseId: null, boughtRate: null, closedAt: null, stillSetAsideOn: null, version: 1, createdAt: at, updatedAt: at };
      goals.set(record.id, record);
      return copyGoal(record);
    },
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const g = find(organizationId, id);
      if (!g) return { kind: 'not_found' };
      if (g.version !== expectedVersion) return { kind: 'stale', record: copyGoal(g) };
      if (g.boughtExpenseId !== null && patch.status !== undefined && patch.status !== 'CLOSED') return { kind: 'bought' };
      if ((patch.openingMinor ?? g.openingMinor) + savedBy(id) < 0n) return { kind: 'negative' };
      return write(applyPatch(of(organizationId), g, patch, at));
    },
    remove: async (organizationId, id, expectedVersion) => {
      const g = find(organizationId, id);
      if (!g) return { kind: 'not_found' };
      if (g.version !== expectedVersion) return { kind: 'stale', record: copyGoal(g) };
      goals.delete(id);
      for (const e of [...entries.values()]) if (e.goalId === id) entries.delete(e.id);
      move(renumbered(of(organizationId).filter((x) => x.status !== 'CLOSED').sort(inOrder)));
      return { kind: 'removed' };
    },
    addEntry: async (organizationId, goalId, entry, at) => {
      const g = find(organizationId, goalId);
      if (!g) return { kind: 'not_found' };
      if (g.status === 'CLOSED') return { kind: 'closed' };
      const twin = answersMonth(entry.kind) ? [...entries.values()].find((e) => e.goalId === goalId && answersMonth(e.kind) && monthOf(e.occurredOn) === monthOf(entry.occurredOn)) : undefined;
      const replaced = twin && takesPlaceOf(entry.kind, twin.kind) ? twin : null;
      if (twin && !replaced) return { kind: 'month_done', entry: copyEntry(twin) };
      if (g.openingMinor + savedBy(goalId) + entry.amountMinor < 0n) return { kind: 'negative' };
      if (replaced) entries.delete(replaced.id);
      const record = copyEntry({ id: randomUUID(), goalId, organizationId, ...entry, createdAt: at });
      entries.set(record.id, record);
      return { kind: 'added', entry: copyEntry(record) };
    },
    removeEntry: async (organizationId, goalId, entryId) => {
      const g = find(organizationId, goalId);
      const e = entries.get(entryId);
      if (!g || !e || e.goalId !== goalId) return { kind: 'not_found' };
      if (g.status === 'CLOSED') return { kind: 'closed' };
      if (g.openingMinor + savedBy(goalId) - e.amountMinor < 0n) return { kind: 'negative' };
      entries.delete(entryId);
      return { kind: 'removed' };
    },
    buy: async (organizationId, id, expectedVersion, { expenseId, rate }, at) => {
      const g = find(organizationId, id);
      if (!g) return { kind: 'not_found' };
      if (g.version !== expectedVersion) return { kind: 'stale', record: copyGoal(g) };
      if (g.boughtExpenseId !== null) return { kind: 'bought' };
      if (!liveExpense(organizationId, expenseId)) return { kind: 'expense_not_found' };
      if ([...goals.values()].some((x) => x.boughtExpenseId === expenseId)) return { kind: 'expense_taken' };
      return write(applyPatch(of(organizationId), g, { status: 'CLOSED', boughtExpenseId: expenseId, boughtRate: rate && { ...rate } }, at));
    },
    unbuy: async (organizationId, id, expectedVersion, at) => {
      const g = find(organizationId, id);
      if (!g || g.boughtExpenseId === null) return { kind: 'not_found' };
      if (g.version !== expectedVersion) return { kind: 'stale', record: copyGoal(g) };
      return write(applyPatch(of(organizationId), g, { status: 'ACTIVE', boughtExpenseId: null, boughtRate: null }, at));
    },
  };
}
