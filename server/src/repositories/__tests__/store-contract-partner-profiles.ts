import { describe, expect, it } from 'vitest';
import { UniqueViolation } from '../memory.js';
import type { AssignProfileOwnerInput, ConnectOwnedProfileInput, LedgerStore, ProvisionPartnerProfileInput } from '../ports.js';

/** MUT-2554 (ADR-799) storage contract: an app's business and its owner are written together or not at all. */
export function describeLedgerStorePartnerProfilesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 12);
  const at = new Date(Date.UTC(2026, 11, 26, 9, 0, 0));
  const later = new Date(Date.UTC(2026, 11, 26, 10, 0, 0));

  async function person(store: LedgerStore) {
    const { user } = await store.users.create({
      email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: '$argon2id$x', locale: 'en',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at,
    });
    return user.id;
  }
  const input = (ownerUserId: string, over: Partial<ProvisionPartnerProfileInput> = {}): ProvisionPartnerProfileInput => ({
    ownerUserId, provider: 'MTHOOL', externalTenantId: `t-${unique()}`, name: 'Atelier', slug: `atelier-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', freeBusinessCap: 1, requestId: 'req-1', at: later, ...over,
  });
  async function made(store: LedgerStore, i: ProvisionPartnerProfileInput) {
    const result = await store.partnerProfiles.provision(i);
    if (result.kind !== 'created') throw new Error(result.kind);
    return result;
  }
  const businesses = async (store: LedgerStore, userId: string) => (await store.organizations.listOwnedBy(userId)).filter((o) => o.personalOwnerUserId === null);
  const chosen = async (store: LedgerStore, userId: string) => (await store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] })).activeBusinesses?.get(userId) ?? [];
  const actions = async (store: LedgerStore, organizationId: string) => (await store.audit.listByOrganization(organizationId, 50)).map((e) => e.action);
  async function ownerless(store: LedgerStore, connected = true) {
    const org = await store.organizations.create({ name: 'Old', slug: `old-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    if (connected) await store.integrations.connect({ organizationId: org.id, provider: 'MTHOOL', externalTenantId: `t-${unique()}`, displayName: 'Old', connectedByApiKeyId: null, at });
    return org.id;
  }

  describe(`${name} LedgerStore partner profiles contract (MUT-2554)`, () => {
    it('provision writes the business, its owner, its connection, the business role and the audit', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const { organization, integration } = await made(store, input(userId, { externalTenantId: `x-${unique()}` }));
      const stored = await store.organizations.getById(organization.id);
      expect(stored).toMatchObject({ ownerUserId: userId, profileType: 'BUSINESS', personalOwnerUserId: null });
      expect(stored?.firmOwnerUserId ?? null).toBeNull();
      expect(await store.memberships.find(userId, organization.id)).toMatchObject({ role: 'OWNER' });
      expect(integration).toMatchObject({ organizationId: organization.id, provider: 'MTHOOL', status: 'CONNECTED' });
      expect((await store.users.getById(userId))?.businessAt).toEqual(later);
      expect(await actions(store, organization.id)).toEqual(expect.arrayContaining(['organization.provisioned_for_partner', 'organization.created', 'membership.granted']));
      expect(await chosen(store, userId)).toEqual([]);
    });

    it('a taken tenant leaves nothing behind: no business, no role, no kept-open choice', async () => {
      const store = await makeStore();
      const [first, second] = [await person(store), await person(store)];
      const old = await store.organizations.createOwned(second, { name: 'Old', slug: `s-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at }, 5, { actorId: second, requestId: null });
      if (old.kind !== 'created') throw new Error('limit');
      const one = input(first);
      await made(store, one);
      await expect(store.partnerProfiles.provision(input(second, { externalTenantId: one.externalTenantId }))).rejects.toBeInstanceOf(UniqueViolation);
      expect((await businesses(store, second)).map((o) => o.id)).toEqual([old.organization.id]);
      expect(await chosen(store, second)).toEqual([]);
      expect((await store.users.getById(second))?.businessAt ?? null).toBeNull();
      expect(await actions(store, old.organization.id)).not.toContain('billing.active_businesses_chosen');
    });

    it('two at once for one tenant make one business', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const externalTenantId = `t-${unique()}`;
      const results = await Promise.allSettled([1, 2].map(() => store.partnerProfiles.provision(input(userId, { externalTenantId }))));
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: expect.any(UniqueViolation) });
      expect(await businesses(store, userId)).toHaveLength(1);
    });

    it('two at once for one person’s two tenants keep the first one open', async () => {
      const store = await makeStore();
      const userId = await person(store);
      await Promise.all([1, 2].map(() => made(store, input(userId))));
      const ids = (await businesses(store, userId)).map((o) => o.id);
      const kept = await chosen(store, userId);
      expect(ids).toHaveLength(2);
      expect(kept).toHaveLength(1);
      expect(ids).toContain(kept[0]);
    });

    it('keeps open what the person had within the free count, and a business Malafat covers does not count', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const covered = (await made(store, input(userId))).organization.id;
      await store.integrations.connect({ organizationId: covered, provider: 'MALAFAT', externalTenantId: `m-${unique()}`, displayName: 'M', connectedByApiKeyId: null, at });
      const first = (await made(store, input(userId))).organization.id;
      expect(await chosen(store, userId)).toEqual([]);
      const second = (await made(store, input(userId))).organization.id;
      expect(await chosen(store, userId)).toEqual([first]);
      expect(await actions(store, first)).toContain('billing.active_businesses_chosen');
      expect(await actions(store, second)).not.toContain('billing.active_businesses_chosen');
    });

    it('gives nothing to a disabled person or one nobody knows', async () => {
      const store = await makeStore();
      const userId = await person(store);
      await store.users.setStatus(userId, 'DISABLED', at);
      expect(await store.partnerProfiles.provision(input(userId))).toEqual({ kind: 'owner_unavailable' });
      expect(await store.partnerProfiles.provision(input('00000000-0000-4000-8000-000000000000'))).toEqual({ kind: 'owner_unavailable' });
      expect(await businesses(store, userId)).toEqual([]);
    });

    it('connectOwned connects only a business the person created, once per app', async () => {
      const store = await makeStore();
      const [userId, other] = [await person(store), await person(store)];
      const { organization } = await made(store, input(userId, { provider: 'SONDOK' }));
      const pick = (over: Partial<ConnectOwnedProfileInput> = {}): ConnectOwnedProfileInput => ({ ownerUserId: userId, organizationId: organization.id, provider: 'MTHOOL', externalTenantId: `t-${unique()}`, displayName: 'A', requestId: null, at: later, ...over });
      expect(await store.partnerProfiles.connectOwned(pick({ ownerUserId: other }))).toEqual({ kind: 'not_found' });
      const personal = (await store.organizations.listOwnedBy(userId)).find((o) => o.personalOwnerUserId)!.id;
      expect(await store.partnerProfiles.connectOwned(pick({ organizationId: personal }))).toEqual({ kind: 'not_found' });
      const taken = (await made(store, input(other))).integration.externalTenantId;
      await expect(store.partnerProfiles.connectOwned(pick({ externalTenantId: taken }))).rejects.toBeInstanceOf(UniqueViolation);
      const done = await store.partnerProfiles.connectOwned(pick());
      expect(done).toMatchObject({ kind: 'connected', integration: { organizationId: organization.id, status: 'CONNECTED' } });
      expect(await store.partnerProfiles.connectOwned(pick())).toMatchObject({ kind: 'taken', integration: { status: 'CONNECTED' } });
      expect(await actions(store, organization.id)).toContain('organization.partner_connected');
    });

    it('lists the app businesses nobody owns, and assignOwner gives one its owner', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const mine = (await made(store, input(userId))).organization.id;
      const old = await ownerless(store);
      const unconnected = await ownerless(store, false);
      const listed = () => store.partnerProfiles.listOwnerless().then((rows) => rows.map((r) => r.organizationId));
      expect(await listed()).toContain(old);
      expect(await listed()).not.toContain(mine);
      expect(await listed()).not.toContain(unconnected);

      const assign = (over: Partial<AssignProfileOwnerInput> = {}): AssignProfileOwnerInput => ({ organizationId: old, ownerUserId: userId, freeBusinessCap: 1, dryRun: false, at: later, ...over });
      expect(await store.partnerProfiles.assignOwner(assign({ dryRun: true }))).toMatchObject({ kind: 'would_assign' });
      expect((await store.organizations.getById(old))?.ownerUserId).toBeNull();
      expect(await chosen(store, userId)).toEqual([]);

      expect(await store.partnerProfiles.assignOwner(assign())).toMatchObject({ kind: 'assigned' });
      expect(await store.organizations.getById(old)).toMatchObject({ ownerUserId: userId, profileType: 'BUSINESS', firmOwnerUserId: null });
      expect(await store.memberships.find(userId, old)).toMatchObject({ role: 'OWNER' });
      expect(await actions(store, old)).toContain('organization.owner_assigned');
      // Criterion 9: the business they had stays the open one.
      expect(await chosen(store, userId)).toEqual([mine]);
      expect(await listed()).not.toContain(old);
      expect(await store.partnerProfiles.assignOwner(assign())).toEqual({ kind: 'refused', reason: 'HAS_OWNER' });
    });

    it('assignOwner takes nothing from a named owner, and makes that same person the creator', async () => {
      const store = await makeStore();
      const [userId, other] = [await person(store), await person(store)];
      const org = await ownerless(store);
      await store.memberships.grant(userId, org, at);
      expect((await store.organizations.getById(org))?.firmOwnerUserId).toBe(userId);
      const base = { organizationId: org, freeBusinessCap: 1, dryRun: false, at: later };
      expect(await store.partnerProfiles.assignOwner({ ...base, ownerUserId: other })).toEqual({ kind: 'refused', reason: 'HAS_OWNER' });
      expect(await store.partnerProfiles.assignOwner({ ...base, ownerUserId: userId })).toMatchObject({ kind: 'assigned' });
      expect(await store.organizations.getById(org)).toMatchObject({ ownerUserId: userId, firmOwnerUserId: null });
    });

    it('assignOwner refuses a business no app has, one with a live key, and an unusable person', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const base = { ownerUserId: userId, freeBusinessCap: 1, dryRun: false, at: later };
      expect(await store.partnerProfiles.assignOwner({ ...base, organizationId: await ownerless(store, false) })).toEqual({ kind: 'refused', reason: 'NOT_AN_APP_BUSINESS' });
      expect(await store.partnerProfiles.assignOwner({ ...base, organizationId: '00000000-0000-4000-8000-000000000000' })).toEqual({ kind: 'refused', reason: 'NOT_FOUND' });
      const keyed = await ownerless(store);
      const key = await store.apiKeys.create({ organizationId: keyed, provider: 'MTHOOL', name: 'k', prefix: unique().slice(0, 8), keyHash: unique(), environment: 'test', scopes: [], expiresAt: null });
      expect(await store.partnerProfiles.assignOwner({ ...base, organizationId: keyed })).toEqual({ kind: 'refused', reason: 'HAS_API_KEY' });
      expect(key).toBeTruthy();
      await store.users.setStatus(userId, 'DISABLED', at);
      expect(await store.partnerProfiles.assignOwner({ ...base, organizationId: await ownerless(store) })).toEqual({ kind: 'refused', reason: 'OWNER_UNAVAILABLE' });
    });
  });
}
