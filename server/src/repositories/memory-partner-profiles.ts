import { randomUUID } from 'node:crypto';
import { keepOpenChoice } from '../billing/business-cap.js';
import { addressColumnsFor } from '../organization-address.js';
import { addedFromTeamAudit, assignRefusal, connectedAudit, keptOpenAudit, mayConnect, mayOwn, ownerAssignedAudit, provisionedAudit } from '../partner-profiles.js';
import { UniqueViolation } from './memory.js';
import type { AuditEventInput, IntegrationProvider, IntegrationRecord, MembershipRecord, Organization, PartnerProfileRepository, ProvisionPartnerProfileInput, UserRecord } from './ports.js';

export interface PartnerProfileRows {
  orgs: Map<string, Organization>;
  integrations: Map<string, IntegrationRecord>;
  memberships: Map<string, MembershipRecord>;
  people: Map<string, UserRecord>;
  choices: Map<string, string[]>;
  /** MUT-2812: whether a business connected to Malafat is covered by it. */
  malafatCovers: (organizationId: string, at: Date) => boolean;
  hasLiveKey: (organizationId: string) => boolean;
  /** What an erased business left under its id. */
  hasLeftovers: (organizationId: string) => boolean;
  recordTeam: (organizationId: string, at: Date) => void;
  /** MUT-2781: run before a person is given access. */
  startAccess: (userId: string, organizationId: string, at: Date) => void;
  audit: (events: AuditEventInput[], at: Date) => void;
}

/** MUT-2554 (ADR-799): one definition with prisma-partner-profiles.ts. Each write runs without an `await`, so it is whole. */
export function memoryPartnerProfiles(rows: PartnerProfileRows): PartnerProfileRepository {
  const usable = (userId: string) => {
    const person = rows.people.get(userId);
    return mayOwn(person ? { status: person.status, closing: person.closure != null } : null);
  };
  const connectionOf = (organizationId: string, provider: IntegrationProvider) => [...rows.integrations.values()].find((i) => i.organizationId === organizationId && i.provider === provider);
  const connect = (organizationId: string, provider: IntegrationProvider, externalTenantId: string, displayName: string, at: Date): IntegrationRecord => {
    const record: IntegrationRecord = { id: randomUUID(), organizationId, provider, externalTenantId, displayName, status: 'CONNECTED', connectedByApiKeyId: null, connectedAt: at, disconnectedAt: null, delegationEnabledAt: null, delegationEnabledBy: null, returnHosts: [] };
    rows.integrations.set(record.id, record);
    return record;
  };
  const assertTenantFree = (provider: IntegrationProvider, externalTenantId: string) => {
    if ([...rows.integrations.values()].some((i) => i.provider === provider && i.externalTenantId === externalTenantId)) throw new UniqueViolation('integrations.provider_externalTenantId');
  };
  const keepOpen = (userId: string, exceptId: string | null, cap: number, requestId: string | null, at: Date) => {
    const malafat = (id: string) => connectionOf(id, 'MALAFAT')?.status === 'CONNECTED' && rows.malafatCovers(id, at);
    const existing = [...rows.orgs.values()].filter((o) => o.ownerUserId === userId && o.personalOwnerUserId === null && o.id !== exceptId && !malafat(o.id)).map((o) => o.id);
    const choice = keepOpenChoice(existing, rows.choices.get(userId) ?? [], cap);
    if (!choice) return;
    rows.choices.set(userId, choice);
    rows.audit(keptOpenAudit(choice, requestId), at);
  };
  const giveBusinessRole = (userId: string, at: Date) => {
    const person = rows.people.get(userId)!;
    if (person.businessAt === null) Object.assign(person, { businessAt: at, updatedAt: at });
  };
  const makeOwnerMember = (userId: string, organizationId: string, at: Date) => {
    const key = `${userId}:${organizationId}`;
    rows.memberships.set(key, { userId, organizationId, role: 'OWNER', createdAt: rows.memberships.get(key)?.createdAt ?? at });
  };
  const connectable = (o: Organization, userId: string) => mayConnect(o, userId, rows.memberships.get(`${userId}:${o.id}`)?.role ?? null);

  const newBusiness = (id: string, input: Pick<ProvisionPartnerProfileInput, 'name' | 'slug' | 'defaultCurrency' | 'timezone' | 'ownerUserId' | 'at'>): Organization => {
    const organization: Organization = {
      id, name: input.name, slug: input.slug, defaultCurrency: input.defaultCurrency, timezone: input.timezone, profileType: 'BUSINESS', ownerUserId: input.ownerUserId, personalOwnerUserId: null,
      version: 1, memberSyncAt: null, moneyOwnerMtb3aAt: null, ...addressColumnsFor(null), createdAt: input.at,
    };
    rows.orgs.set(id, organization);
    return organization;
  };

  return {
    provision: async (input) => {
      if (!usable(input.ownerUserId)) return { kind: 'owner_unavailable' };
      assertTenantFree(input.provider, input.externalTenantId);
      if ([...rows.orgs.values()].some((o) => o.slug === input.slug)) throw new UniqueViolation('organizations.slug');
      keepOpen(input.ownerUserId, null, input.freeBusinessCap, input.requestId, input.at);
      const organization = newBusiness(randomUUID(), input);
      makeOwnerMember(input.ownerUserId, organization.id, input.at);
      giveBusinessRole(input.ownerUserId, input.at);
      const integration = connect(organization.id, input.provider, input.externalTenantId, input.name, input.at);
      rows.audit(provisionedAudit(organization, integration.id, input), input.at);
      return { kind: 'created', organization: { ...organization }, integration: { ...integration } };
    },
    hasLeftovers: async (organizationId) => rows.hasLeftovers(organizationId),
    addFromTeam: async (input) => {
      if (!usable(input.ownerUserId)) return { kind: 'owner_unavailable' };
      if (rows.orgs.has(input.organizationId)) return { kind: 'exists' };
      if (rows.hasLeftovers(input.organizationId)) return { kind: 'kept_records' };
      if (input.connection) assertTenantFree(input.connection.provider, input.connection.externalTenantId);
      if ([...rows.orgs.values()].some((o) => o.slug === input.slug)) throw new UniqueViolation('organizations.slug');
      keepOpen(input.ownerUserId, null, input.freeBusinessCap, input.requestId, input.at);
      const organization = newBusiness(input.organizationId, input);
      makeOwnerMember(input.ownerUserId, organization.id, input.at);
      rows.recordTeam(organization.id, input.at);
      giveBusinessRole(input.ownerUserId, input.at);
      const integration = input.connection ? connect(organization.id, input.connection.provider, input.connection.externalTenantId, input.name, input.at) : null;
      rows.audit(addedFromTeamAudit(organization, integration?.id ?? null, input), input.at);
      return { kind: 'created', organization: { ...organization }, integration: integration && { ...integration } };
    },
    listConnectable: async (userId) =>
      [...rows.orgs.values()]
        .filter((o) => connectable(o, userId))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((o) => ({ ...o })),
    connectOwned: async (input) => {
      const organization = rows.orgs.get(input.organizationId);
      if (!organization || !connectable(organization, input.ownerUserId)) return { kind: 'not_found' };
      const existing = connectionOf(organization.id, input.provider);
      if (existing) return { kind: 'taken', integration: { ...existing } };
      assertTenantFree(input.provider, input.externalTenantId);
      const integration = connect(organization.id, input.provider, input.externalTenantId, input.displayName, input.at);
      rows.audit([connectedAudit(organization.id, integration.id, input)], input.at);
      return { kind: 'connected', integration: { ...integration } };
    },
    listOwnerless: async () =>
      [...rows.orgs.values()]
        .filter((o) => o.ownerUserId === null && o.personalOwnerUserId === null && o.memberSyncAt === null)
        .map((o) => ({ organizationId: o.id, providers: [...rows.integrations.values()].filter((i) => i.organizationId === o.id && i.status === 'CONNECTED').map((i) => i.provider).sort(), createdAt: o.createdAt, firmOwnerUserId: o.firmOwnerUserId ?? null }))
        .filter((o) => o.providers.length > 0)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.organizationId.localeCompare(b.organizationId)),
    assignOwner: async (input) => {
      const organization = rows.orgs.get(input.organizationId);
      if (!organization) return { kind: 'refused', reason: 'NOT_FOUND' };
      const reason = assignRefusal({
        organization,
        connected: [...rows.integrations.values()].some((i) => i.organizationId === organization.id && i.status === 'CONNECTED'),
        hasLiveKey: rows.hasLiveKey(organization.id),
        ownerUserId: input.ownerUserId,
        ownerUsable: usable(input.ownerUserId),
      });
      if (reason) return { kind: 'refused', reason };
      if (input.dryRun) return { kind: 'would_assign', organization: { ...organization } };
      keepOpen(input.ownerUserId, organization.id, input.freeBusinessCap, null, input.at);
      Object.assign(organization, { ownerUserId: input.ownerUserId, profileType: 'BUSINESS', firmOwnerUserId: null, version: organization.version + 1 });
      rows.startAccess(input.ownerUserId, organization.id, input.at);
      makeOwnerMember(input.ownerUserId, organization.id, input.at);
      giveBusinessRole(input.ownerUserId, input.at);
      rows.audit(ownerAssignedAudit(organization.id, input.ownerUserId), input.at);
      return { kind: 'assigned', organization: { ...organization } };
    },
  };
}
