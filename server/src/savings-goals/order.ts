import type { SavingsGoalPatch, SavingsGoalRecord } from '../repositories/ports.js';

/**
 * MUT-2456: what a write does to a profile's goals and their order, the same on both stores. The goals that are not
 * closed hold positions 0, 1, 2…; 0 is the main goal. A closed goal keeps the position it had and counts for nothing.
 */
export interface OrderedWrite {
  next: SavingsGoalRecord;
  /** The other goals whose position moves; their versions stay. */
  moved: Array<{ id: string; position: number }>;
}

export const inOrder = (a: SavingsGoalRecord, b: SavingsGoalRecord): number => {
  if ((a.status === 'CLOSED') !== (b.status === 'CLOSED')) return a.status === 'CLOSED' ? 1 : -1;
  if (a.status === 'CLOSED') return b.closedAt!.getTime() - a.closedAt!.getTime() || (a.id < b.id ? -1 : 1);
  return a.position - b.position;
};

/** `goals`: every goal of the profile, `goal` among them. */
export function applyPatch(goals: readonly SavingsGoalRecord[], goal: SavingsGoalRecord, patch: SavingsGoalPatch & Partial<Pick<SavingsGoalRecord, 'boughtExpenseId' | 'boughtRate'>>, at: Date): OrderedWrite {
  const status = patch.status ?? goal.status;
  const next: SavingsGoalRecord = { ...goal, ...patch, status, closedAt: status === 'CLOSED' ? (goal.closedAt ?? at) : null, version: goal.version + 1, updatedAt: at };
  const others = goals.filter((g) => g.id !== goal.id && g.status !== 'CLOSED').sort(inOrder);
  if (status === 'CLOSED') return { next: { ...next, position: goal.position }, moved: renumbered(others) };
  const reopened = goal.status === 'CLOSED';
  const position = Math.min(patch.position ?? (reopened ? others.length : goal.position), others.length);
  return { next: { ...next, position }, moved: renumbered(others, position) };
}

/** Closes the gaps, leaving `free` for the goal that takes it. */
export function renumbered(goals: readonly SavingsGoalRecord[], free = goals.length): OrderedWrite['moved'] {
  return goals.map((g, i) => ({ id: g.id, from: g.position, position: i < free ? i : i + 1 })).filter((g) => g.from !== g.position).map(({ id, position }) => ({ id, position }));
}
