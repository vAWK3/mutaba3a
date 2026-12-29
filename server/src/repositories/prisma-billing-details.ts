import { Prisma, type PrismaClient } from '@prisma/client';
import { planBillingSave, type BillingDetailsRecord, type BillingDetailsRepository } from '../billing-details/records.js';

/** MUT-2418 (ADR-785): billing details on Postgres. A save locks the row first, so it can't pass a first issue unseen. */
export function prismaBillingDetails(prisma: () => PrismaClient): BillingDetailsRepository {
  const get = (organizationId: string): Promise<BillingDetailsRecord | null> => prisma().organizationBillingDetails.findUnique({ where: { organizationId } });
  return {
    due: null,
    get,
    owing: async (organizationIds) => {
      if (organizationIds.length === 0) return [];
      const rows = await prisma().$queryRaw<Array<{ id: string }>>`
        SELECT o."id"::text AS "id" FROM "organizations" o
        LEFT JOIN "organization_billing_details" b ON b."organizationId" = o."id"
        WHERE o."id" = ANY(${[...organizationIds]}::uuid[]) AND o."ownerUserId" IS NOT NULL AND o."personalOwnerUserId" IS NULL
          AND o."profileType" IS DISTINCT FROM 'PERSONAL' AND o."memberSyncAt" IS NULL AND b."confirmedAt" IS NULL`;
      return rows.map((r) => r.id);
    },
    save: async ({ organizationId, details, expectedVersion, userId, at }) => {
      try {
        return await prisma().$transaction(async (tx) => {
          const [current = null] = await tx.$queryRaw<BillingDetailsRecord[]>`SELECT * FROM "organization_billing_details" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          const issued = await tx.issuedDocument.findFirst({ where: { organizationId }, select: { id: true } });
          const plan = planBillingSave(current, details, expectedVersion, issued !== null, at);
          if (plan.kind !== 'write') return plan;
          const data = { ...details, confirmedAt: at, confirmedByUserId: userId, countryLockedAt: plan.countryLockedAt, updatedAt: at };
          const record = current
            ? await tx.organizationBillingDetails.update({ where: { organizationId }, data: { ...data, version: { increment: 1 } } })
            : await tx.organizationBillingDetails.create({ data: { organizationId, ...data, createdAt: at } });
          return { kind: 'saved' as const, record };
        });
      } catch (err) {
        // Two first saves at once: the other one won.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { kind: 'stale', record: await get(organizationId) };
        throw err;
      }
    },
  };
}

/** Inside the issue's transaction: the first document locks a confirmed country. A row already locked, or unconfirmed, is left alone. */
export async function lockBillingCountryTx(tx: Prisma.TransactionClient, organizationId: string, at: Date): Promise<void> {
  await tx.organizationBillingDetails.updateMany({ where: { organizationId, confirmedAt: { not: null }, countryLockedAt: null }, data: { countryLockedAt: at } });
}
