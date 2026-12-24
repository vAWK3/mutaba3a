import type { Prisma, Budget, BudgetLine, BudgetLineChange, PrismaClient } from '@prisma/client';
import { changedMonths, normalized, type BudgetAmounts } from '../budgets/amounts.js';
import { duplicateOf } from '../budgets/line-key.js';
import { fiscalMonths, remapMonths } from '../budgets/months.js';
import type { AddBudgetLinesResult, BudgetActor, BudgetDirection, BudgetLineChangeRecord, BudgetLineRecord, BudgetLineSource, BudgetRecord, BudgetRepository, BudgetStatus, NewBudgetLine } from './ports.js';

/** MUT-1515 (ADR-743): budgets on Postgres. Amounts are JSON numbers: MAX_AMOUNT_MINOR is below 2^53, so they are exact. */
type Tx = Prisma.TransactionClient;

/** Stored JSON numbers as minor units. */
export const amountsIn = (json: Prisma.JsonValue): Record<string, bigint> => Object.fromEntries(Object.entries(json as Record<string, number>).map(([m, v]) => [m, BigInt(v)]));
const amountsOut = (amounts: BudgetAmounts): Prisma.InputJsonObject => Object.fromEntries(Object.entries(amounts).map(([m, v]) => [m, Number(v)]));

const toBudget = (r: Budget): BudgetRecord => ({ id: r.id, organizationId: r.organizationId, fiscalYear: r.fiscalYear, startMonth: r.startMonth, status: r.status as BudgetStatus, approvedAt: r.approvedAt, approvedByUserId: r.approvedByUserId, preparedByUserId: r.preparedByUserId, version: r.version, createdAt: r.createdAt, updatedAt: r.updatedAt });

const toLine = (r: BudgetLine): BudgetLineRecord => ({
  id: r.id,
  budgetId: r.budgetId,
  organizationId: r.organizationId,
  direction: r.direction as BudgetDirection,
  name: r.name,
  currency: r.currency,
  amounts: amountsIn(r.amounts),
  categoryId: r.categoryId,
  customerId: r.customerId,
  projectId: r.projectId,
  transferProfileId: r.transferProfileId,
  source: r.source as BudgetLineSource,
  createdByUserId: r.createdByUserId,
  createdByOffice: r.createdByOffice,
  changedByUserId: r.changedByUserId,
  changedByOffice: r.changedByOffice,
  changedAt: r.changedAt,
  endedFrom: r.endedFrom,
  version: r.version,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  deletedAt: r.deletedAt,
});

const toChange = (r: BudgetLineChange): BudgetLineChangeRecord => ({ id: r.id, lineId: r.lineId, organizationId: r.organizationId, userId: r.userId, byOffice: r.byOffice, before: amountsIn(r.before), after: amountsIn(r.after), at: r.at });

const visibleTo = (organizationId: string): Prisma.BudgetLineWhereInput => ({ OR: [{ organizationId }, { transferProfileId: organizationId }] });
const inOrder: Prisma.BudgetLineOrderByWithRelationInput[] = [{ createdAt: 'asc' }, { id: 'asc' }];

/** One writer per profile at a time. */
async function lock(tx: Tx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
}

/** A transfer's lines are held by the profile they were made on, whichever side writes: that profile's lock is the one. */
async function lockLines(tx: Tx, organizationId: string, ids: readonly string[]): Promise<BudgetLineRecord[]> {
  const where: Prisma.BudgetLineWhereInput = { id: { in: [...new Set(ids)] }, ...visibleTo(organizationId) };
  const owners = await tx.budgetLine.findMany({ where, select: { organizationId: true }, distinct: ['organizationId'], orderBy: { organizationId: 'asc' } });
  for (const owner of owners) await lock(tx, owner.organizationId);
  return (await tx.budgetLine.findMany({ where, orderBy: inOrder })).map(toLine);
}

const liveOf = async (tx: Tx, budgetId: string) => (await tx.budgetLine.findMany({ where: { budgetId, deletedAt: null } })).map(toLine);

async function insert(tx: Tx, budget: Pick<BudgetRecord, 'id' | 'organizationId'>, lines: readonly NewBudgetLine[], actor: BudgetActor, cap: number | null, at: Date): Promise<Exclude<AddBudgetLinesResult, { kind: 'not_found' }>> {
  const live = await liveOf(tx, budget.id);
  const twin = duplicateOf(live, lines);
  if (twin) return { kind: 'duplicate', line: twin };
  if (cap !== null && live.length + lines.length > cap) return { kind: 'cap', used: live.length };
  const added: BudgetLineRecord[] = [];
  for (const [i, l] of lines.entries()) {
    // 1 ms apart, so the order given is the order read back.
    const createdAt = new Date(at.getTime() + i);
    added.push(toLine(await tx.budgetLine.create({ data: { budgetId: budget.id, organizationId: budget.organizationId, direction: l.direction, name: l.name, currency: l.currency, amounts: amountsOut(normalized(l.amounts)), categoryId: l.categoryId, customerId: l.customerId, projectId: l.projectId, transferProfileId: l.transferProfileId, source: l.source, createdByUserId: actor.userId, createdByOffice: actor.office, createdAt, updatedAt: createdAt } })));
  }
  return { kind: 'added', lines: added };
}

/** Rolls back a create whose lines were refused, and carries the refusal out. */
class Refused extends Error {
  constructor(readonly result: Exclude<AddBudgetLinesResult, { kind: 'not_found' } | { kind: 'added' }>) {
    super('budget lines refused');
  }
}

export function prismaBudgets(prisma: () => PrismaClient): BudgetRepository {
  return {
    async fiscalStartOf(organizationId) {
      return (await prisma().organization.findUnique({ where: { id: organizationId }, select: { fiscalYearStartMonth: true } }))?.fiscalYearStartMonth ?? 1;
    },
    async setFiscalStart(organizationId, startMonth, at) {
      await prisma().$transaction(async (tx) => {
        await lock(tx, organizationId);
        await tx.organization.update({ where: { id: organizationId }, data: { fiscalYearStartMonth: startMonth } });
        for (const b of await tx.budget.findMany({ where: { organizationId, status: 'DRAFT', startMonth: { not: startMonth } } })) {
          await tx.budget.update({ where: { id: b.id }, data: { startMonth, version: { increment: 1 }, updatedAt: at } });
          for (const l of (await tx.budgetLine.findMany({ where: { budgetId: b.id } })).map(toLine)) {
            await tx.budgetLine.update({ where: { id: l.id }, data: { amounts: amountsOut(normalized(remapMonths(l.amounts, b.fiscalYear, startMonth))), version: { increment: 1 }, updatedAt: at } });
          }
        }
      });
    },
    async list(organizationId) {
      return (await prisma().budget.findMany({ where: { organizationId }, orderBy: { fiscalYear: 'asc' } })).map(toBudget);
    },
    async getById(organizationId, id) {
      const row = await prisma().budget.findFirst({ where: { id, organizationId } });
      return row ? toBudget(row) : null;
    },
    async create({ organizationId, fiscalYear, startMonth, preparedByUserId, lines, actor, cap }, at) {
      try {
        return await prisma().$transaction(async (tx) => {
          await lock(tx, organizationId);
          const taken = await tx.budget.findUnique({ where: { organizationId_fiscalYear: { organizationId, fiscalYear } } });
          if (taken) return { kind: 'exists' as const, budget: toBudget(taken) };
          const budget = toBudget(await tx.budget.create({ data: { organizationId, fiscalYear, startMonth, status: 'DRAFT', preparedByUserId, createdAt: at, updatedAt: at } }));
          const result = await insert(tx, budget, lines, actor, cap, at);
          if (result.kind !== 'added') throw new Refused(result);
          return { kind: 'created' as const, budget, lines: result.lines };
        });
      } catch (err) {
        if (err instanceof Refused) return err.result;
        throw err;
      }
    },
    async setStatus(organizationId, id, expectedVersion, status, userId, at) {
      return prisma().$transaction(async (tx) => {
        await lock(tx, organizationId);
        const row = await tx.budget.findFirst({ where: { id, organizationId } });
        if (!row) return { kind: 'not_found' as const };
        if (row.version !== expectedVersion) return { kind: 'stale' as const, record: toBudget(row) };
        const approved = status === 'APPROVED';
        return { kind: 'updated' as const, record: toBudget(await tx.budget.update({ where: { id }, data: { status, approvedAt: approved ? at : null, approvedByUserId: approved ? userId : null, version: { increment: 1 }, updatedAt: at } })) };
      });
    },
    async deleteDraft(organizationId, id) {
      return prisma().$transaction(async (tx) => {
        await lock(tx, organizationId);
        // The lines and their history go with it (ON DELETE CASCADE).
        return (await tx.budget.deleteMany({ where: { id, organizationId, status: 'DRAFT' } })).count > 0;
      });
    },
    async linesOf(budget) {
      const months = new Set(fiscalMonths(budget.fiscalYear, budget.startMonth));
      const rows = await prisma().budgetLine.findMany({ where: { AND: [{ OR: [{ budgetId: budget.id, organizationId: budget.organizationId }, { transferProfileId: budget.organizationId }] }, { OR: [{ deletedAt: null }, { endedFrom: { not: null } }] }] }, orderBy: inOrder });
      return rows.map(toLine).filter((l) => l.budgetId === budget.id || Object.keys(l.amounts).some((m) => months.has(m)));
    },
    async getLine(organizationId, id) {
      const row = await prisma().budgetLine.findFirst({ where: { id, ...visibleTo(organizationId) } });
      return row ? toLine(row) : null;
    },
    async addLines({ organizationId, budgetId, lines, actor, cap }, at) {
      return prisma().$transaction(async (tx) => {
        await lock(tx, organizationId);
        const budget = await tx.budget.findFirst({ where: { id: budgetId, organizationId } });
        return budget ? insert(tx, budget, lines, actor, cap, at) : { kind: 'not_found' as const };
      });
    },
    async updateLine(organizationId, id, expectedVersion, patch, actor, at) {
      return prisma().$transaction(async (tx) => {
        const l = (await lockLines(tx, organizationId, [id]))[0];
        if (!l || l.deletedAt !== null) return { kind: 'not_found' as const };
        if (l.version !== expectedVersion) return { kind: 'stale' as const, record: l };
        const next = { ...l, ...patch, amounts: normalized(patch.amounts ?? l.amounts) };
        const twin = duplicateOf((await liveOf(tx, l.budgetId)).filter((x) => x.id !== id), [next]);
        if (twin) return { kind: 'duplicate' as const, line: twin };
        const row = await tx.budgetLine.update({ where: { id }, data: { name: next.name, currency: next.currency, amounts: amountsOut(next.amounts), categoryId: next.categoryId, customerId: next.customerId, projectId: next.projectId, changedByUserId: actor.userId, changedByOffice: actor.office, changedAt: at, version: { increment: 1 }, updatedAt: at } });
        const change = changedMonths(l.amounts, next.amounts);
        if (change) await tx.budgetLineChange.create({ data: { lineId: id, organizationId: l.organizationId, userId: actor.userId, byOffice: actor.office, before: amountsOut(change.before), after: amountsOut(change.after), at } });
        return { kind: 'updated' as const, record: toLine(row) };
      });
    },
    async removeLines(organizationId, ids, endedFrom, actor, at) {
      return prisma().$transaction(async (tx) => {
        const live = (await lockLines(tx, organizationId, ids)).filter((l) => l.deletedAt === null);
        const removed: BudgetLineRecord[] = [];
        for (const l of live) removed.push(toLine(await tx.budgetLine.update({ where: { id: l.id }, data: { deletedAt: at, endedFrom, changedByUserId: actor.userId, changedByOffice: actor.office, changedAt: at, version: { increment: 1 }, updatedAt: at } })));
        return removed;
      });
    },
    async restoreLines(organizationId, ids, cap, at) {
      return prisma().$transaction(async (tx): Promise<AddBudgetLinesResult> => {
        const gone = (await lockLines(tx, organizationId, ids)).filter((l) => l.deletedAt !== null);
        if (gone.length === 0) return { kind: 'not_found' };
        for (const budgetId of new Set(gone.map((l) => l.budgetId))) {
          const live = await liveOf(tx, budgetId);
          const back = gone.filter((l) => l.budgetId === budgetId);
          const twin = duplicateOf(live, back);
          if (twin) return { kind: 'duplicate', line: twin };
          if (cap !== null && live.length + back.length > cap) return { kind: 'cap', used: live.length };
        }
        const lines: BudgetLineRecord[] = [];
        for (const l of gone) lines.push(toLine(await tx.budgetLine.update({ where: { id: l.id }, data: { deletedAt: null, endedFrom: null, version: { increment: 1 }, updatedAt: at } })));
        return { kind: 'added', lines };
      });
    },
    async changesOf(organizationId, lineId) {
      const rows = await prisma().budgetLineChange.findMany({ where: { lineId, line: visibleTo(organizationId) }, orderBy: [{ at: 'desc' }, { id: 'desc' }] });
      return rows.map(toChange);
    },
  };
}
