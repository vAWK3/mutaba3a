import { Prisma, type PrismaClient } from '@prisma/client';
import type { AuditEventInput, JsonObject, StepUpKeyRecord, StepUpRepository } from './ports.js';

type KeyRow = { id: string; integrationId: string; kid: string; jwk: Prisma.JsonValue; createdAt: Date; retiredAt: Date | null };
const toKey = (r: KeyRow): StepUpKeyRecord => ({ id: r.id, integrationId: r.integrationId, kid: r.kid, jwk: r.jwk as JsonObject, createdAt: r.createdAt, retiredAt: r.retiredAt });

/** MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids in Postgres (`auditRows` from prisma.ts). */
export function prismaStepUp(db: () => PrismaClient, auditRows: (events: AuditEventInput[], at: Date) => Prisma.AuditEventCreateManyInput[]): StepUpRepository {
  return {
    putKey: async ({ integrationId, kid, jwk, at, retiresAt, audit }) =>
      db().$transaction(async (tx) => {
        const same = await tx.integrationStepUpKey.findUnique({ where: { integrationId_kid: { integrationId, kid } } });
        if (same) return JSON.stringify(same.jwk) === JSON.stringify(jwk) ? { kind: 'unchanged' as const, key: toKey(same) } : { kind: 'kid_taken' as const };
        await tx.integrationStepUpKey.updateMany({ where: { integrationId, retiredAt: null }, data: { retiredAt: retiresAt } });
        const row = await tx.integrationStepUpKey.create({ data: { integrationId, kid, jwk: jwk as Prisma.InputJsonObject, createdAt: at } });
        if (audit.length) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return { kind: 'created' as const, key: toKey(row) };
      }),
    usableKeys: async (integrationId, now) =>
      (await db().integrationStepUpKey.findMany({ where: { integrationId, OR: [{ retiredAt: null }, { retiredAt: { gt: now } }] }, orderBy: { createdAt: 'desc' } })).map(toKey),
    claimJti: async ({ integrationId, jti, expiresAt, now }) => {
      await db().stepUpJti.deleteMany({ where: { integrationId, expiresAt: { lt: now } } });
      try {
        await db().stepUpJti.create({ data: { integrationId, jti, expiresAt } });
        return true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
        throw err;
      }
    },
  };
}
