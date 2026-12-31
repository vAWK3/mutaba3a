import type { Prisma, PrismaClient, ProfileTaxIdentity } from '@prisma/client';
import { copyChanges, type IssuerIdentityCopy } from '../business-identity/compose.js';
import type { DealerType } from '../issuing/types.js';
import { dealerTypeOf, type FieldChanges } from '../tax-identity/business-type.js';
import type { TaxIdentityRecord, TaxIdentityRepository, TaxIdentityState } from '../tax-identity/records.js';
import { issuingFactsOf } from '../tax-identity/required.js';
import { identityFromIssuer } from '../tax-identity/sync.js';
import { businessIdentityChanged } from './prisma-partner-events.js';

/**
 * MUT-1406 (ADR-474): tax identities on Postgres. A write and the issuer details' mirror (legal name, dealer type) run in
 * one transaction; so does an issuer save and the identity's sync (`syncTaxIdentityFromIssuer`, called by `putIssuer`).
 */
export function toTaxIdentity(row: ProfileTaxIdentity): TaxIdentityRecord {
  return {
    organizationId: row.organizationId,
    legalName: row.legalName,
    tradeName: row.tradeName,
    businessType: row.businessType,
    incomeTaxTrack: row.incomeTaxTrack,
    activity: row.activity,
    companyNumber: row.companyNumber,
    idNumberSealed: row.idNumberSealed,
    idNumberDigest: row.idNumberDigest,
    idNumberLast4: row.idNumberLast4,
    withholdingFileNumber: row.withholdingFileNumber,
    vatFileNumber: row.vatFileNumber,
    fieldChanges: (row.fieldChanges ?? {}) as FieldChanges,
    answeredAt: row.answeredAt,
    answeredByUserId: row.answeredByUserId,
    laterAt: row.laterAt,
    ownerSeenAt: row.ownerSeenAt,
    ownerRemindedAt: row.ownerRemindedAt,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const json = (changes: FieldChanges) => changes as Prisma.InputJsonObject;

async function mirrorOntoIssuer(tx: Prisma.TransactionClient, organizationId: string, legalName: string, dealerType: DealerType, at: Date): Promise<void> {
  await tx.issuerDetails.updateMany({ where: { organizationId, NOT: { legalName, dealerType } }, data: { legalName, dealerType, version: { increment: 1 }, updatedAt: at } });
}

/**
 * MUT-1962 (ADR-554): writes the owners' copy onto the issuer details inside `tx`, when they exist: every field that
 * differs, version + 1 once. Nothing when the profile has no issuer details yet (they are made from the owners).
 */
export async function applyIssuerCopy(tx: Prisma.TransactionClient, organizationId: string, copy: IssuerIdentityCopy, at: Date): Promise<void> {
  const issuer = await tx.issuerDetails.findUnique({ where: { organizationId }, select: { legalName: true, dealerType: true, vatId: true, address: true, city: true } });
  const changed = copyChanges(issuer, copy);
  if (changed.length === 0) return;
  const data = Object.fromEntries(changed.map((f) => [f, copy[f]]));
  await tx.issuerDetails.update({ where: { organizationId }, data: { ...data, version: { increment: 1 }, updatedAt: at } });
}

/** Issuer details were saved inside `tx`: a business profile's tax identity takes their name and type (ADR-474 d2). */
export async function syncTaxIdentityFromIssuer(tx: Prisma.TransactionClient, organizationId: string, issuer: { legalName: string; dealerType: DealerType; country: string }, countryBefore: string | null, at: Date): Promise<void> {
  const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { personalOwnerUserId: true, profileType: true } });
  if (!org || org.personalOwnerUserId !== null || org.profileType === 'PERSONAL') return;
  const [locked] = await tx.$queryRaw<ProfileTaxIdentity[]>`SELECT * FROM "profile_tax_identities" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  const current = locked ? toTaxIdentity(locked) : null;
  const sync = identityFromIssuer(current, issuer, at);
  if (!sync) {
    // MUT-2438: while no country is confirmed, partner apps read the issuer details'.
    if (issuer.country !== countryBefore && !(await tx.organizationBillingDetails.count({ where: { organizationId, confirmedAt: { not: null }, country: { not: null } } }))) await businessIdentityChanged(tx, organizationId, at);
    return;
  }
  const data = { ...sync.values, fieldChanges: json(sync.fieldChanges), answeredAt: sync.answeredAt, updatedAt: at };
  if (current) await tx.profileTaxIdentity.update({ where: { organizationId }, data: { ...data, version: { increment: 1 } } });
  else await tx.profileTaxIdentity.upsert({ where: { organizationId }, create: { organizationId, ...data, createdAt: at }, update: { ...data, version: { increment: 1 } } });
  // MUT-1970 (ADR-557): the name or type changed from the issuer details: the business identity moved.
  await businessIdentityChanged(tx, organizationId, at);
}

const PERSON_NUMBER_SQL = '^5[128]';

export function prismaTaxIdentities(db: () => PrismaClient): TaxIdentityRepository {
  async function stamp(organizationId: string, field: 'laterAt' | 'ownerSeenAt', at: Date): Promise<TaxIdentityRecord> {
    const row = await db().profileTaxIdentity.upsert({ where: { organizationId }, create: { organizationId, [field]: at, createdAt: at, updatedAt: at }, update: { [field]: at } });
    return toTaxIdentity(row);
  }

  return {
    get: async (organizationId) => {
      const row = await db().profileTaxIdentity.findUnique({ where: { organizationId } });
      return row ? toTaxIdentity(row) : null;
    },

    listOf: async (organizationIds) => (organizationIds.length === 0 ? [] : (await db().profileTaxIdentity.findMany({ where: { organizationId: { in: [...organizationIds] } } })).map(toTaxIdentity)),

    statesOf: async (organizationIds) => {
      const out = new Map<string, TaxIdentityState>();
      if (organizationIds.length === 0) return out;
      const rows = await db().profileTaxIdentity.findMany({ where: { organizationId: { in: [...organizationIds] } }, select: { organizationId: true, answeredAt: true, laterAt: true, businessType: true, incomeTaxTrack: true } });
      for (const r of rows) out.set(r.organizationId, { answeredAt: r.answeredAt, laterAt: r.laterAt, businessType: r.businessType, incomeTaxTrack: r.incomeTaxTrack });
      return out;
    },

    put: (organizationId, write, expectedVersion, at, issuerCopy) =>
      db().$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<ProfileTaxIdentity[]>`SELECT * FROM "profile_tax_identities" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (expectedVersion === null && locked) return { kind: 'stale' as const, record: toTaxIdentity(locked) };
        if (expectedVersion !== null && !locked) return { kind: 'not_found' as const };
        if (locked && locked.version !== expectedVersion) return { kind: 'stale' as const, record: toTaxIdentity(locked) };
        const { sealed, answered, fieldChanges, ...values } = write;
        const data = { ...values, ...(sealed ?? {}), fieldChanges: json(fieldChanges), updatedAt: at, ...(answered && (!locked || locked.answeredAt === null) ? { answeredAt: answered.at, answeredByUserId: answered.userId } : {}) };
        const row = locked
          ? await tx.profileTaxIdentity.update({ where: { organizationId }, data: { ...data, version: { increment: 1 } } })
          : await tx.profileTaxIdentity.create({ data: { organizationId, ...data, createdAt: at } });
        if (issuerCopy) await applyIssuerCopy(tx, organizationId, issuerCopy, at);
        else if (row.legalName !== null && row.businessType !== null) await mirrorOntoIssuer(tx, organizationId, row.legalName, dealerTypeOf(row.businessType), at);
        // MUT-1970 (ADR-557): every Business details write, whoever's door, moves the version and tells each connected app.
        await businessIdentityChanged(tx, organizationId, at);
        return { kind: locked ? ('updated' as const) : ('created' as const), record: toTaxIdentity(row) };
      }),

    markLater: (organizationId, at) => stamp(organizationId, 'laterAt', at),
    markOwnerSeen: (organizationId, at) => stamp(organizationId, 'ownerSeenAt', at),

    issuingFactsOf: async (organizationId) => {
      const row = await db().profileTaxIdentity.findUnique({ where: { organizationId }, select: { businessType: true, legalName: true, companyNumber: true, vatFileNumber: true, idNumberSealed: true, ownerRemindedAt: true } });
      return row ? { ...issuingFactsOf(row)!, ownerRemindedAt: row.ownerRemindedAt } : null;
    },

    claimOwnerReminder: async (organizationId, at, since) => {
      // The row first (a profile that never answered has none), then one conditional stamp: two bookkeepers at once send once.
      await db().profileTaxIdentity.createMany({ data: [{ organizationId, createdAt: at, updatedAt: at }], skipDuplicates: true });
      const { count } = await db().profileTaxIdentity.updateMany({ where: { organizationId, OR: [{ ownerRemindedAt: null }, { ownerRemindedAt: { lte: since } }] }, data: { ownerRemindedAt: at } });
      const row = await db().profileTaxIdentity.findUniqueOrThrow({ where: { organizationId }, select: { ownerRemindedAt: true } });
      return { claimed: count === 1, remindedAt: row.ownerRemindedAt ?? at };
    },

    listIdBackfill: async (after, limit) =>
      db().$queryRaw<Array<{ organizationId: string; vatId: string }>>`
        SELECT t."organizationId", i."vatId"
        FROM "profile_tax_identities" t
        JOIN "issuer_details" i ON i."organizationId" = t."organizationId"
        WHERE t."idNumberSealed" IS NULL AND t."companyNumber" IS NULL AND i."vatId" !~ ${PERSON_NUMBER_SQL}
          AND (${after}::uuid IS NULL OR t."organizationId" > ${after}::uuid)
        ORDER BY t."organizationId"
        LIMIT ${limit}`,

    setBackfilledId: async (organizationId, sealed, at) => {
      const { count } = await db().profileTaxIdentity.updateMany({ where: { organizationId, idNumberSealed: null, companyNumber: null }, data: { ...sealed, updatedAt: at } });
      return count === 1;
    },
  };
}
