import type { Prisma, PrismaClient, SavingsGoal, SavingsGoalEntry } from '@prisma/client';
import { monthOf } from '../dates.js';
import { answersMonth, MONTH_ANSWERS, takesPlaceOf, type GoalEntryKind } from '../savings-goals/plan.js';
import { applyPatch, inOrder, renumbered, type OrderedWrite } from '../savings-goals/order.js';
import type { SavingsGoalEntryRecord, SavingsGoalKind, SavingsGoalRate, SavingsGoalRecord, SavingsGoalRepository, SavingsGoalStatus } from './ports.js';

/** MUT-2456 (ADR-750): goals on Postgres. */
type Tx = Prisma.TransactionClient;
type RateRow = { rate: Prisma.Decimal | null; rateDate: string | null };

const RATE_DECIMALS = 8;
const rateOf = (r: RateRow): SavingsGoalRate | null => (r.rate === null ? null : { rate: r.rate.toFixed(RATE_DECIMALS), rateSource: 'ECB', rateDate: r.rateDate! });

/** Exported for the records export, which reads the same rows. */
export const toSavingsGoal = (r: SavingsGoal): SavingsGoalRecord => ({
  id: r.id,
  organizationId: r.organizationId,
  name: r.name,
  kind: r.kind as SavingsGoalKind,
  currency: r.currency,
  targetMinor: r.targetMinor,
  openingMinor: r.openingMinor,
  targetDate: r.targetDate,
  monthlyMinor: r.monthlyMinor,
  planFrom: r.planFrom,
  status: r.status as SavingsGoalStatus,
  position: r.position,
  boughtExpenseId: r.boughtExpenseId,
  boughtRate: rateOf({ rate: r.boughtRate, rateDate: r.boughtRateDate }),
  closedAt: r.closedAt,
  stillSetAsideOn: r.stillSetAsideOn,
  version: r.version,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

export const toSavingsGoalEntry = (r: SavingsGoalEntry): SavingsGoalEntryRecord => ({
  id: r.id,
  goalId: r.goalId,
  organizationId: r.organizationId,
  kind: r.kind as GoalEntryKind,
  amountMinor: r.amountMinor,
  occurredOn: r.occurredOn,
  original: r.originalCurrency === null ? null : { currency: r.originalCurrency, amountMinor: r.originalMinor!, ...rateOf(r)! },
  createdAt: r.createdAt,
});

/** The columns a write sets; ids and `createdAt` never change. */
function goalData(g: SavingsGoalRecord): Prisma.SavingsGoalUncheckedUpdateInput {
  const { name, kind, targetMinor, openingMinor, targetDate, monthlyMinor, planFrom, status, position, boughtExpenseId, boughtRate, closedAt, stillSetAsideOn, version, updatedAt } = g;
  return { name, kind, targetMinor, openingMinor, targetDate, monthlyMinor, planFrom, status, position, boughtExpenseId, boughtRate: boughtRate?.rate ?? null, boughtRateDate: boughtRate?.rateDate ?? null, closedAt, stillSetAsideOn, version, updatedAt };
}

/** One writer per profile at a time, then what it holds. */
async function locked(tx: Tx, organizationId: string): Promise<SavingsGoalRecord[]> {
  await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
  return (await tx.savingsGoal.findMany({ where: { organizationId } })).map(toSavingsGoal).sort(inOrder);
}

const savedBy = async (tx: Tx, goalId: string): Promise<bigint> => (await tx.savingsGoalEntry.aggregate({ where: { goalId }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0n;

async function move(tx: Tx, moved: OrderedWrite['moved']): Promise<void> {
  for (const { id, position } of moved) await tx.$executeRaw`UPDATE "savings_goals" SET "position" = ${position} WHERE "id" = ${id}::uuid`;
}

async function write(tx: Tx, { next, moved }: OrderedWrite) {
  await move(tx, moved);
  return { kind: 'updated' as const, record: toSavingsGoal(await tx.savingsGoal.update({ where: { id: next.id }, data: goalData(next) })) };
}

export function prismaSavingsGoals(prisma: () => PrismaClient): SavingsGoalRepository {
  return {
    async list(organizationId) {
      return (await prisma().savingsGoal.findMany({ where: { organizationId } })).map(toSavingsGoal).sort(inOrder);
    },
    async getById(organizationId, id) {
      const row = await prisma().savingsGoal.findFirst({ where: { id, organizationId } });
      return row && toSavingsGoal(row);
    },
    async entriesOf(organizationId) {
      return (await prisma().savingsGoalEntry.findMany({ where: { organizationId }, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] })).map(toSavingsGoalEntry);
    },
    async create(organizationId, goal, at) {
      return prisma().$transaction(async (tx) => {
        const position = (await locked(tx, organizationId)).filter((g) => g.status !== 'CLOSED').length;
        return toSavingsGoal(await tx.savingsGoal.create({ data: { organizationId, ...goal, status: 'ACTIVE', position, createdAt: at, updatedAt: at } }));
      });
    },
    async update(organizationId, id, expectedVersion, patch, at) {
      return prisma().$transaction(async (tx) => {
        const goals = await locked(tx, organizationId);
        const g = goals.find((x) => x.id === id);
        if (!g) return { kind: 'not_found' as const };
        if (g.version !== expectedVersion) return { kind: 'stale' as const, record: g };
        if (g.boughtExpenseId !== null && patch.status !== undefined && patch.status !== 'CLOSED') return { kind: 'bought' as const };
        if ((patch.openingMinor ?? g.openingMinor) + (await savedBy(tx, id)) < 0n) return { kind: 'negative' as const };
        return write(tx, applyPatch(goals, g, patch, at));
      });
    },
    async remove(organizationId, id, expectedVersion) {
      return prisma().$transaction(async (tx) => {
        const goals = await locked(tx, organizationId);
        const g = goals.find((x) => x.id === id);
        if (!g) return { kind: 'not_found' as const };
        if (g.version !== expectedVersion) return { kind: 'stale' as const, record: g };
        // Its entries go with it (ON DELETE CASCADE).
        await tx.savingsGoal.delete({ where: { id } });
        await move(tx, renumbered(goals.filter((x) => x.id !== id && x.status !== 'CLOSED')));
        return { kind: 'removed' as const };
      });
    },
    async addEntry(organizationId, goalId, entry, at) {
      return prisma().$transaction(async (tx) => {
        const g = (await locked(tx, organizationId)).find((x) => x.id === goalId);
        if (!g) return { kind: 'not_found' as const };
        if (g.status === 'CLOSED') return { kind: 'closed' as const };
        const there = answersMonth(entry.kind) ? await tx.savingsGoalEntry.findFirst({ where: { goalId, kind: { in: [...MONTH_ANSWERS] }, occurredOn: { startsWith: monthOf(entry.occurredOn) } } }) : null;
        const twin = there && toSavingsGoalEntry(there);
        const replaced = twin && takesPlaceOf(entry.kind, twin.kind) ? twin : null;
        if (twin && !replaced) return { kind: 'month_done' as const, entry: twin };
        if (g.openingMinor + (await savedBy(tx, goalId)) + entry.amountMinor < 0n) return { kind: 'negative' as const };
        if (replaced) await tx.savingsGoalEntry.delete({ where: { id: replaced.id } });
        const { original, ...plain } = entry;
        const row = await tx.savingsGoalEntry.create({ data: { goalId, organizationId, ...plain, originalCurrency: original?.currency ?? null, originalMinor: original?.amountMinor ?? null, rate: original?.rate ?? null, rateDate: original?.rateDate ?? null, createdAt: at } });
        return { kind: 'added' as const, entry: toSavingsGoalEntry(row) };
      });
    },
    async removeEntry(organizationId, goalId, entryId) {
      return prisma().$transaction(async (tx) => {
        const g = (await locked(tx, organizationId)).find((x) => x.id === goalId);
        const e = g ? await tx.savingsGoalEntry.findFirst({ where: { id: entryId, goalId } }) : null;
        if (!g || !e) return { kind: 'not_found' as const };
        if (g.status === 'CLOSED') return { kind: 'closed' as const };
        if (g.openingMinor + (await savedBy(tx, goalId)) - e.amountMinor < 0n) return { kind: 'negative' as const };
        await tx.savingsGoalEntry.delete({ where: { id: entryId } });
        return { kind: 'removed' as const };
      });
    },
    async buy(organizationId, id, expectedVersion, { expenseId, rate }, at) {
      return prisma().$transaction(async (tx) => {
        const goals = await locked(tx, organizationId);
        const g = goals.find((x) => x.id === id);
        if (!g) return { kind: 'not_found' as const };
        if (g.version !== expectedVersion) return { kind: 'stale' as const, record: g };
        if (g.boughtExpenseId !== null) return { kind: 'bought' as const };
        if (!(await tx.expense.findFirst({ where: { id: expenseId, organizationId, deletedAt: null }, select: { id: true } }))) return { kind: 'expense_not_found' as const };
        if (await tx.savingsGoal.findUnique({ where: { boughtExpenseId: expenseId }, select: { id: true } })) return { kind: 'expense_taken' as const };
        return write(tx, applyPatch(goals, g, { status: 'CLOSED', boughtExpenseId: expenseId, boughtRate: rate }, at));
      });
    },
    async unbuy(organizationId, id, expectedVersion, at) {
      return prisma().$transaction(async (tx) => {
        const goals = await locked(tx, organizationId);
        const g = goals.find((x) => x.id === id);
        if (!g || g.boughtExpenseId === null) return { kind: 'not_found' as const };
        if (g.version !== expectedVersion) return { kind: 'stale' as const, record: g };
        return write(tx, applyPatch(goals, g, { status: 'ACTIVE', boughtExpenseId: null, boughtRate: null }, at));
      });
    },
  };
}
