import { Prisma, type PrismaClient } from '@prisma/client';
import { countryMoved, planBillingSave, type BillingDetailsRecord, type BillingDetailsRepository } from '../billing-details/records.js';
import { businessIdentityChanged } from './prisma-partner-events.js';

/**
 * MUT-2418 (ADR-785): billing details on Postgres. A save locks the business first and an issue holds a key share on it
 * (`lockBillingCountryTx`), so neither passes the other unseen, a first confirmation (no row to lock yet) included.
 */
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
          await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
          const [current = null] = await tx.$queryRaw<BillingDetailsRecord[]>`SELECT * FROM "organization_billing_details" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          const issued = await tx.issuedDocument.findFirst({ where: { organizationId }, orderBy: { issuedAt: 'desc' }, select: { jurisdiction: true } });
          const plan = planBillingSave(current, details, expectedVersion, issued?.jurisdiction ?? null, at);
          if (plan.kind !== 'write') return plan;
          const data = { ...details, confirmedAt: at, confirmedByUserId: userId, countryLockedAt: plan.countryLockedAt, updatedAt: at };
          const record = current
            ? await tx.organizationBillingDetails.update({ where: { organizationId }, data: { ...data, version: { increment: 1 } } })
            : await tx.organizationBillingDetails.create({ data: { organizationId, ...data, createdAt: at } });
          if (countryMoved(current, details)) await businessIdentityChanged(tx, organizationId, at);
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

/**
 * Inside the issue's transaction: the first document locks a confirmed country. A row already locked, or unconfirmed, is
 * left alone. MUT-2743: the confirmed country when it isn't the document's (confirmed since it was composed); null = go on.
 */
export async function lockBillingCountryTx(tx: Prisma.TransactionClient, organizationId: string, country: string, at: Date): Promise<string | null> {
  await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR KEY SHARE`;
  const row = await tx.organizationBillingDetails.findUnique({ where: { organizationId }, select: { country: true, confirmedAt: true } });
  if (row?.confirmedAt && row.country !== country) return row.country;
  await tx.organizationBillingDetails.updateMany({ where: { organizationId, confirmedAt: { not: null }, countryLockedAt: null }, data: { countryLockedAt: at } });
  return null;
}
