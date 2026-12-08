import type { Prisma, PrismaClient } from '@prisma/client';
import type { MomentProfileRepository } from './ports.js';

/**
 * MUT-1230 (ADR-445): the learned profile on `users.momentProfile` and its `momentProfileAt` cursor. The nightly job takes
 * the stalest profiles first (never-computed first), so a run that stops early resumes where it left off and a second run
 * the same night finds nothing due.
 */
export function prismaMomentProfiles(db: () => PrismaClient): MomentProfileRepository {
  return {
    of: async (userId) => {
      const row = await db().user.findUnique({ where: { id: userId }, select: { momentProfile: true, momentProfileAt: true } });
      return { profile: row?.momentProfile ?? null, computedAt: row?.momentProfileAt ?? null };
    },

    dueForLearning: async ({ staleBefore, activeSince, limit }) => {
      const rows = await db().user.findMany({
        where: {
          status: 'ACTIVE',
          closeRequestedAt: null,
          AND: [
            { OR: [{ momentProfileAt: null }, { momentProfileAt: { lt: staleBefore } }] },
            { OR: [{ momentProfileAt: { not: null } }, { lastSignInAt: { gte: activeSince } }, { momentEvents: { some: { at: { gt: activeSince } } } }] },
          ],
        },
        // Postgres sorts NULLs last on ASC unless told otherwise: never-computed people first.
        orderBy: [{ momentProfileAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
        take: limit,
        select: { id: true },
      });
      return rows.map((r) => r.id);
    },

    save: async (entries) => {
      let written = 0;
      for (const { userId, profile, computedAt } of entries) {
        const { count } = await db().user.updateMany({ where: { id: userId }, data: { momentProfile: profile as Prisma.InputJsonValue, momentProfileAt: computedAt } });
        written += count;
      }
      return written;
    },
  };
}
