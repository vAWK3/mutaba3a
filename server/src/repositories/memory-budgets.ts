import { randomUUID } from 'node:crypto';
import { changedMonths, normalized } from '../budgets/amounts.js';
import { duplicateOf } from '../budgets/line-key.js';
import { fiscalMonths, remapMonths } from '../budgets/months.js';
import type { AddBudgetLinesResult, BudgetActor, BudgetLineChangeRecord, BudgetLineRecord, BudgetRecord, BudgetRepository, NewBudgetLine } from './ports.js';

export interface BudgetSettingsRecord {
  organizationId: string;
  fiscalYearStartMonth: number;
}

/** MUT-1515: the store's own maps, so the signed-out portal keeps budgets on the device (the local snapshot holds them). */
export interface BudgetMaps {
  budgets: Map<string, BudgetRecord>;
  budgetLines: Map<string, BudgetLineRecord>;
  budgetLineChanges: Map<string, BudgetLineChangeRecord>;
  budgetSettings: Map<string, BudgetSettingsRecord>;
}

const copyLine = (l: BudgetLineRecord): BudgetLineRecord => ({ ...l, amounts: { ...l.amounts } });
const visibleTo = (l: BudgetLineRecord, organizationId: string) => l.organizationId === organizationId || l.transferProfileId === organizationId;

export function memoryBudgets(maps: BudgetMaps): BudgetRepository {
  const { budgets, budgetLines, budgetLineChanges, budgetSettings } = maps;
  const liveOf = (budgetId: string) => [...budgetLines.values()].filter((l) => l.budgetId === budgetId && l.deletedAt === null);

  function insert(budget: BudgetRecord, lines: readonly NewBudgetLine[], actor: BudgetActor, cap: number | null, at: Date): Exclude<AddBudgetLinesResult, { kind: 'not_found' }> {
    const live = liveOf(budget.id);
    const twin = duplicateOf(live, lines);
    if (twin) return { kind: 'duplicate', line: twin };
    if (cap !== null && live.length + lines.length > cap) return { kind: 'cap', used: live.length };
    const added = lines.map((l, i): BudgetLineRecord => {
      // 1 ms apart, so the order given is the order read back.
      const createdAt = new Date(at.getTime() + i);
      return { id: randomUUID(), budgetId: budget.id, organizationId: budget.organizationId, ...l, amounts: normalized(l.amounts), createdByUserId: actor.userId, createdByOffice: actor.office, changedByUserId: null, changedByOffice: false, changedAt: null, endedFrom: null, version: 1, createdAt, updatedAt: createdAt, deletedAt: null };
    });
    for (const line of added) budgetLines.set(line.id, line);
    return { kind: 'added', lines: added.map(copyLine) };
  }

  return {
    fiscalStartOf: async (organizationId) => budgetSettings.get(organizationId)?.fiscalYearStartMonth ?? 1,
    setFiscalStart: async (organizationId, startMonth, at) => {
      budgetSettings.set(organizationId, { organizationId, fiscalYearStartMonth: startMonth });
      for (const b of [...budgets.values()].filter((x) => x.organizationId === organizationId && x.status === 'DRAFT' && x.startMonth !== startMonth)) {
        budgets.set(b.id, { ...b, startMonth, version: b.version + 1, updatedAt: at });
        for (const l of [...budgetLines.values()].filter((x) => x.budgetId === b.id)) budgetLines.set(l.id, { ...l, amounts: normalized(remapMonths(l.amounts, b.fiscalYear, startMonth)), version: l.version + 1, updatedAt: at });
      }
    },
    list: async (organizationId) => [...budgets.values()].filter((b) => b.organizationId === organizationId).sort((a, b) => a.fiscalYear - b.fiscalYear).map((b) => ({ ...b })),
    getById: async (organizationId, id) => {
      const b = budgets.get(id);
      return b?.organizationId === organizationId ? { ...b } : null;
    },
    create: async ({ organizationId, fiscalYear, startMonth, preparedByUserId, lines, actor, cap }, at) => {
      const taken = [...budgets.values()].find((b) => b.organizationId === organizationId && b.fiscalYear === fiscalYear);
      if (taken) return { kind: 'exists', budget: { ...taken } };
      const budget: BudgetRecord = { id: randomUUID(), organizationId, fiscalYear, startMonth, status: 'DRAFT', approvedAt: null, approvedByUserId: null, preparedByUserId, version: 1, createdAt: at, updatedAt: at };
      const result = insert(budget, lines, actor, cap, at);
      if (result.kind !== 'added') return result;
      budgets.set(budget.id, budget);
      return { kind: 'created', budget: { ...budget }, lines: result.lines };
    },
    setStatus: async (organizationId, id, expectedVersion, status, userId, at) => {
      const b = budgets.get(id);
      if (!b || b.organizationId !== organizationId) return { kind: 'not_found' };
      if (b.version !== expectedVersion) return { kind: 'stale', record: { ...b } };
      const next: BudgetRecord = { ...b, status, approvedAt: status === 'APPROVED' ? at : null, approvedByUserId: status === 'APPROVED' ? userId : null, version: b.version + 1, updatedAt: at };
      budgets.set(id, next);
      return { kind: 'updated', record: { ...next } };
    },
    deleteDraft: async (organizationId, id) => {
      const b = budgets.get(id);
      if (!b || b.organizationId !== organizationId || b.status !== 'DRAFT') return false;
      const gone = new Set([...budgetLines.values()].filter((l) => l.budgetId === id).map((l) => l.id));
      for (const c of [...budgetLineChanges.values()]) if (gone.has(c.lineId)) budgetLineChanges.delete(c.id);
      for (const lineId of gone) budgetLines.delete(lineId);
      budgets.delete(id);
      return true;
    },
    linesOf: async (budget) => {
      const months = new Set(fiscalMonths(budget.fiscalYear, budget.startMonth));
      const shown = [...budgetLines.values()].filter((l) => l.deletedAt === null || l.endedFrom !== null);
      const own = shown.filter((l) => l.budgetId === budget.id && l.organizationId === budget.organizationId);
      const incoming = shown.filter((l) => l.transferProfileId === budget.organizationId && Object.keys(l.amounts).some((m) => months.has(m)));
      return [...own, ...incoming].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map(copyLine);
    },
    getLine: async (organizationId, id) => {
      const l = budgetLines.get(id);
      return l && visibleTo(l, organizationId) ? copyLine(l) : null;
    },
    addLines: async ({ organizationId, budgetId, lines, actor, cap }, at) => {
      const b = budgets.get(budgetId);
      if (!b || b.organizationId !== organizationId) return { kind: 'not_found' };
      return insert(b, lines, actor, cap, at);
    },
    updateLine: async (organizationId, id, expectedVersion, patch, actor, at) => {
      const l = budgetLines.get(id);
      if (!l || !visibleTo(l, organizationId) || l.deletedAt !== null) return { kind: 'not_found' };
      if (l.version !== expectedVersion) return { kind: 'stale', record: copyLine(l) };
      const next: BudgetLineRecord = { ...l, ...patch, amounts: normalized(patch.amounts ?? l.amounts), changedByUserId: actor.userId, changedByOffice: actor.office, changedAt: at, version: l.version + 1, updatedAt: at };
      const twin = duplicateOf(liveOf(l.budgetId).filter((x) => x.id !== id), [next]);
      if (twin) return { kind: 'duplicate', line: twin };
      budgetLines.set(id, next);
      const change = changedMonths(l.amounts, next.amounts);
      if (change) {
        const changeId = randomUUID();
        budgetLineChanges.set(changeId, { id: changeId, lineId: id, organizationId: l.organizationId, userId: actor.userId, byOffice: actor.office, ...change, at });
      }
      return { kind: 'updated', record: copyLine(next) };
    },
    removeLines: async (organizationId, ids, endedFrom, actor, at) => {
      const removed: BudgetLineRecord[] = [];
      for (const id of new Set(ids)) {
        const l = budgetLines.get(id);
        if (!l || !visibleTo(l, organizationId) || l.deletedAt !== null) continue;
        const next: BudgetLineRecord = { ...l, deletedAt: at, endedFrom, changedByUserId: actor.userId, changedByOffice: actor.office, changedAt: at, version: l.version + 1, updatedAt: at };
        budgetLines.set(id, next);
        removed.push(copyLine(next));
      }
      return removed;
    },
    restoreLines: async (organizationId, ids, cap, at) => {
      const gone = [...new Set(ids)].map((id) => budgetLines.get(id)).filter((l): l is BudgetLineRecord => l !== undefined && visibleTo(l, organizationId) && l.deletedAt !== null);
      if (gone.length === 0) return { kind: 'not_found' };
      for (const budgetId of new Set(gone.map((l) => l.budgetId))) {
        const live = liveOf(budgetId);
        const back = gone.filter((l) => l.budgetId === budgetId);
        const twin = duplicateOf(live, back);
        if (twin) return { kind: 'duplicate', line: twin };
        if (cap !== null && live.length + back.length > cap) return { kind: 'cap', used: live.length };
      }
      return {
        kind: 'added',
        lines: gone.map((l) => {
          const next: BudgetLineRecord = { ...l, deletedAt: null, endedFrom: null, version: l.version + 1, updatedAt: at };
          budgetLines.set(l.id, next);
          return copyLine(next);
        }),
      };
    },
    changesOf: async (organizationId, lineId) => {
      const l = budgetLines.get(lineId);
      if (!l || !visibleTo(l, organizationId)) return [];
      return [...budgetLineChanges.values()].filter((c) => c.lineId === lineId).sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1)).map((c) => ({ ...c, before: { ...c.before }, after: { ...c.after } }));
    },
  };
}
