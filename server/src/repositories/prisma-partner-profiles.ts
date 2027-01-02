import type { PrismaClient } from '@prisma/client';
import { startAccess } from './prisma-receipt-email-senders.js';
import { keepOpenChoice } from '../billing/business-cap.js';
import { MALAFAT_GRANTED_BY } from '../billing/entitlement.js';
import { addedFromTeamAudit, assignRefusal, connectedAudit, keptOpenAudit, mayOwn, ownerAssignedAudit, provisionedAudit } from '../partner-profiles.js';
import type { PartnerProfileRepository, UserStatus } from './ports.js';
import { RETAINED_ISSUING_TABLES } from './prisma-purge-tables.js';
import { auditRows, lockOrganization, translate } from './prisma.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/** What an erased business leaves under its id: the clean-up still owed, which would take a new record's files and papers with it, and what the law keeps, with its log: an archive exported then must not stand for a new record's documents. */
const LEFT_BY_ERASED = ['storage_purges', 'makhzan_erasures', 'issuing_retention_events', ...RETAINED_ISSUING_TABLES];
async function leftUnder(db: Pick<Tx, '$queryRawUnsafe'>, organizationId: string): Promise<boolean> {
  const [row] = await db.$queryRawUnsafe<Array<{ left: boolean }>>(`SELECT (${LEFT_BY_ERASED.map((table) => `EXISTS (SELECT 1 FROM "${table}" WHERE "organizationId" = $1::uuid)`).join(' OR ')}) AS "left"`, organizationId);
  return row!.left;
}

interface LockedPerson { status: UserStatus; deleteAfter: Date | null; activeBusinessIds: string[] }

/** The person's row, held: two sign-ups of theirs, and an account being closed, queue here (NO KEY UPDATE, as createOwned). The choice is NULL for whoever never chose. */
async function lockPerson(tx: Tx, userId: string): Promise<LockedPerson | null> {
  const [person] = await tx.$queryRaw<LockedPerson[]>`SELECT "status"::text AS "status", "deleteAfter", COALESCE("activeBusinessIds", '{}')::text[] AS "activeBusinessIds" FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  return person ?? null;
}
const usable = (person: LockedPerson | null) => mayOwn(person && { status: person.status, closing: person.deleteAfter !== null });

/** `keepOpenChoice` for the businesses they had, `exceptId` (the one being added) left out. */
async function keepOpen(tx: Tx, malafatPays: boolean, userId: string, person: LockedPerson, exceptId: string | null, cap: number, requestId: string | null, at: Date): Promise<void> {
  const existing = await tx.organization.findMany({
    where: { ownerUserId: userId, personalOwnerUserId: null, ...(exceptId ? { id: { not: exceptId } } : {}), NOT: {
        integrations: { some: { provider: 'MALAFAT', status: 'CONNECTED' } },
        // MUT-2812: with MALAFAT_PAYS on, only while its Malafat grant runs.
        ...(malafatPays ? { entitlementGrants: { some: { grantedBy: MALAFAT_GRANTED_BY, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: at } }] } } } : {}),
      } },
    select: { id: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const choice = keepOpenChoice(existing.map((o) => o.id), person.activeBusinessIds, cap);
  if (!choice) return;
  await tx.user.update({ where: { id: userId }, data: { activeBusinessIds: { set: choice } } });
  await tx.auditEvent.createMany({ data: auditRows(keptOpenAudit(choice, requestId), at) });
}

const giveBusinessRole = (tx: Tx, userId: string, at: Date) => tx.user.updateMany({ where: { id: userId, businessAt: null }, data: { businessAt: at, updatedAt: at } });

/** `mayConnect` in SQL: the Business they created, or a firm nobody created that names them as its owner while they are a partner. */
const connectableBy = (userId: string) => ({
  personalOwnerUserId: null,
  OR: [{ ownerUserId: userId, profileType: 'BUSINESS' as const }, { ownerUserId: null, firmOwnerUserId: userId, memberships: { some: { userId, role: 'OWNER' as const } } }],
});

/** MUT-2554 (ADR-799): an app's business with its owner, on Postgres. */
export function prismaPartnerProfiles(db: () => PrismaClient, malafatPays: () => boolean): PartnerProfileRepository {
  return {
    provision: (input) =>
      translate(() =>
        db().$transaction(async (tx) => {
          const person = await lockPerson(tx, input.ownerUserId);
          if (!person || !usable(person)) return { kind: 'owner_unavailable' as const };
          await keepOpen(tx, malafatPays(), input.ownerUserId, person, null, input.freeBusinessCap, input.requestId, input.at);
          const organization = await tx.organization.create({
            data: { name: input.name, slug: input.slug, defaultCurrency: input.defaultCurrency, timezone: input.timezone, profileType: 'BUSINESS', ownerUserId: input.ownerUserId, createdAt: input.at },
          });
          await tx.membership.create({ data: { userId: input.ownerUserId, organizationId: organization.id, role: 'OWNER', createdAt: input.at } });
          await giveBusinessRole(tx, input.ownerUserId, input.at);
          const integration = await tx.integration.create({
            data: { organizationId: organization.id, provider: input.provider, externalTenantId: input.externalTenantId, displayName: input.name, status: 'CONNECTED', connectedByApiKeyId: null, connectedAt: input.at },
          });
          await tx.auditEvent.createMany({ data: auditRows(provisionedAudit(organization, integration.id, input), input.at) });
          return { kind: 'created' as const, organization, integration };
        }),
      ),
    hasLeftovers: (organizationId) => leftUnder(db(), organizationId),
    addFromTeam: (input) =>
      translate(() =>
        db().$transaction(async (tx) => {
          const person = await lockPerson(tx, input.ownerUserId);
          if (!person || !usable(person)) return { kind: 'owner_unavailable' as const };
          if (await tx.organization.findUnique({ where: { id: input.organizationId }, select: { id: true } })) return { kind: 'exists' as const };
          if (await leftUnder(tx, input.organizationId)) return { kind: 'kept_records' as const };
          await keepOpen(tx, malafatPays(), input.ownerUserId, person, null, input.freeBusinessCap, input.requestId, input.at);
          const organization = await tx.organization.create({
            data: { id: input.organizationId, name: input.name, slug: input.slug, defaultCurrency: input.defaultCurrency, timezone: input.timezone, profileType: 'BUSINESS', ownerUserId: input.ownerUserId, createdAt: input.at },
          });
          await tx.membership.create({ data: { userId: input.ownerUserId, organizationId: organization.id, role: 'OWNER', createdAt: input.at } });
          await tx.businessTeam.create({ data: { organizationId: organization.id, source: 'TEAM', mirroredMemberIds: [], updatedAt: input.at } });
          // MUT-2898: with the record, so a stop right after it still leaves the details to be taken.
          await tx.teamDetailsCarry.create({ data: { organizationId: organization.id, updatedAt: input.at } });
          await giveBusinessRole(tx, input.ownerUserId, input.at);
          const integration = input.connection
            ? await tx.integration.create({ data: { organizationId: organization.id, ...input.connection, displayName: input.name, status: 'CONNECTED', connectedByApiKeyId: null, connectedAt: input.at } })
            : null;
          await tx.auditEvent.createMany({ data: auditRows(addedFromTeamAudit(organization, integration?.id ?? null, input), input.at) });
          return { kind: 'created' as const, organization, integration };
        }),
      ),
    listConnectable: (userId) => db().organization.findMany({ where: connectableBy(userId), orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    connectOwned: (input) =>
      translate(() =>
        db().$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findFirst({ where: { id: input.organizationId, ...connectableBy(input.ownerUserId) }, select: { id: true } });
          if (!organization) return { kind: 'not_found' as const };
          const existing = await tx.integration.findUnique({ where: { organizationId_provider: { organizationId: organization.id, provider: input.provider } } });
          if (existing) return { kind: 'taken' as const, integration: existing };
          const integration = await tx.integration.create({
            data: { organizationId: organization.id, provider: input.provider, externalTenantId: input.externalTenantId, displayName: input.displayName, status: 'CONNECTED', connectedByApiKeyId: null, connectedAt: input.at },
          });
          await tx.auditEvent.createMany({ data: auditRows([connectedAudit(organization.id, integration.id, input)], input.at) });
          return { kind: 'connected' as const, integration };
        }),
      ),
    listOwnerless: async () => {
      const rows = await db().organization.findMany({
        where: { ownerUserId: null, personalOwnerUserId: null, memberSyncAt: null, integrations: { some: { status: 'CONNECTED' } } },
        select: { id: true, createdAt: true, firmOwnerUserId: true, integrations: { where: { status: 'CONNECTED' }, select: { provider: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((o) => ({ organizationId: o.id, providers: o.integrations.map((i) => i.provider).sort(), createdAt: o.createdAt, firmOwnerUserId: o.firmOwnerUserId }));
    },
    assignOwner: (input) =>
      translate(() =>
        db().$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findUnique({ where: { id: input.organizationId } });
          if (!organization) return { kind: 'refused' as const, reason: 'NOT_FOUND' as const };
          const person = await lockPerson(tx, input.ownerUserId);
          const [connected, liveKeys] = await Promise.all([
            tx.integration.count({ where: { organizationId: organization.id, status: 'CONNECTED' } }),
            tx.apiKey.count({ where: { organizationId: organization.id, revokedAt: null } }),
          ]);
          const reason = assignRefusal({ organization, connected: connected > 0, hasLiveKey: liveKeys > 0, ownerUserId: input.ownerUserId, ownerUsable: usable(person) });
          if (reason) return { kind: 'refused' as const, reason };
          if (input.dryRun) return { kind: 'would_assign' as const, organization };
          await keepOpen(tx, malafatPays(), input.ownerUserId, person!, organization.id, input.freeBusinessCap, null, input.at);
          const updated = await tx.organization.update({ where: { id: organization.id }, data: { ownerUserId: input.ownerUserId, profileType: 'BUSINESS', firmOwnerUserId: null, version: { increment: 1 } } });
          const key = { userId: input.ownerUserId, organizationId: organization.id };
          await startAccess(tx, { ...key, at: input.at });
          await tx.membership.upsert({ where: { userId_organizationId: key }, create: { ...key, role: 'OWNER', createdAt: input.at }, update: { role: 'OWNER', ownerThroughMalafatAt: null } });
          await giveBusinessRole(tx, input.ownerUserId, input.at);
          await tx.auditEvent.createMany({ data: auditRows(ownerAssignedAudit(organization.id, input.ownerUserId), input.at) });
          return { kind: 'assigned' as const, organization: updated };
        }),
      ),
  };
}
