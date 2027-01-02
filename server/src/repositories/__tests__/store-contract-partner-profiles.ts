import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MALAFAT_GRANTED_BY } from '../../billing/entitlement.js';
import { UniqueViolation } from '../memory.js';
import type { AddTeamBusinessInput, AssignProfileOwnerInput, ConnectOwnedProfileInput, LedgerStore, ProvisionPartnerProfileInput } from '../ports.js';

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

    describe('BAR-131: a business that started in another app', () => {
      const added = (ownerUserId: string, over: Partial<AddTeamBusinessInput> = {}): AddTeamBusinessInput => ({
        organizationId: randomUUID(), ownerUserId, name: 'Olive Press', slug: `olive-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', freeBusinessCap: 1, home: 'makhzan', connection: null, requestId: 'req-1', at: later, ...over,
      });

      const close = async (store: LedgerStore, userId: string) => {
        const session = await store.sessions.create({ userId, tokenDigest: `${randomUUID()}${randomUUID()}`.replace(/-/g, ''), kind: 'cookie', at, idleExpiresAt: later, absoluteExpiresAt: later, userAgent: null });
        await store.users.requestClosure({ userId, at: later, deleteAfter: later, endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      };

      it('gets its record under the same id, with its owner, its team as TEAM and the audit', async () => {
        const store = await makeStore();
        const userId = await person(store);
        const i = added(userId);
        expect(await store.partnerProfiles.addFromTeam(i)).toMatchObject({ kind: 'created', organization: { id: i.organizationId, name: 'Olive Press' }, integration: null });
        expect(await store.organizations.getById(i.organizationId)).toMatchObject({ ownerUserId: userId, profileType: 'BUSINESS', personalOwnerUserId: null });
        expect(await store.memberships.find(userId, i.organizationId)).toMatchObject({ role: 'OWNER' });
        expect(await store.businessTeams.get(i.organizationId)).toMatchObject({ source: 'TEAM', mirroredMemberIds: [] });
        expect((await store.users.getById(userId))?.businessAt).toEqual(later);
        // MUT-2898: its details in the Team service are still to be taken, by one visit at a time.
        const carry = { organizationId: i.organizationId, at: new Date(later.getTime() + 1_000), until: new Date(later.getTime() + 31_000) };
        expect(await store.businessTeams.pendingDetails([i.organizationId, randomUUID()])).toEqual([i.organizationId]);
        const claims = await Promise.all([1, 2].map(() => store.businessTeams.claimDetails(carry)));
        expect(claims.filter(Boolean)).toEqual([{ savedAs: null, fields: [], identityVersion: null, refused: null, supplied: {} }]);
        const noted = { savedAs: 'v1', fields: ['legalName', 'phone'], identityVersion: 3, refused: { email: '' }, supplied: { phone: { here: 'a1', team: 'b2' } } };
        await store.businessTeams.noteDetails({ organizationId: i.organizationId, ...noted, at: carry.at });
        expect(await store.businessTeams.claimDetails({ ...carry, at: carry.until, until: new Date(carry.until.getTime() + 30_000) })).toEqual(noted);
        await store.businessTeams.releaseDetails(i.organizationId);
        expect(await store.businessTeams.claimDetails(carry)).toEqual(noted);
        await store.businessTeams.endDetails(i.organizationId);
        expect(await store.businessTeams.pendingDetails([i.organizationId])).toEqual([]);
        expect(await store.businessTeams.claimDetails({ ...carry, at: new Date(later.getTime() + 999_000) })).toBeNull();
        const events = await store.audit.listByOrganization(i.organizationId, 50);
        expect(events.find((e) => e.action === 'organization.added_from_team')?.metadata).toEqual({ home: 'makhzan', askedBy: 'MTB3A' });
        expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(['organization.created', 'membership.granted']));
      });

      it('connects the app that asked, in the same write; a taken tenant leaves nothing behind', async () => {
        const store = await makeStore();
        const userId = await person(store);
        const connection = { provider: 'MTHOOL' as const, externalTenantId: `t-${unique()}` };
        const i = added(userId, { connection });
        expect(await store.partnerProfiles.addFromTeam(i)).toMatchObject({ kind: 'created', integration: { ...connection, organizationId: i.organizationId, status: 'CONNECTED' } });
        expect(await actions(store, i.organizationId)).toContain('organization.provisioned_for_partner');
        const second = added(userId, { connection });
        await expect(store.partnerProfiles.addFromTeam(second)).rejects.toBeInstanceOf(UniqueViolation);
        expect(await store.organizations.getById(second.organizationId)).toBeNull();
        expect(await store.businessTeams.get(second.organizationId)).toBeNull();
      });

      it('an id that has a record is left as it is, whoever asks, also twice at once', async () => {
        const store = await makeStore();
        const [first, second] = [await person(store), await person(store)];
        const i = added(first);
        const results = await Promise.all([1, 2].map((n) => store.partnerProfiles.addFromTeam({ ...i, slug: `s${n}-${unique()}` })));
        expect(results.map((r) => r.kind).sort()).toEqual(['created', 'exists']);
        expect(await store.partnerProfiles.addFromTeam(added(second, { organizationId: i.organizationId, name: 'Taken over' }))).toEqual({ kind: 'exists' });
        expect(await store.organizations.getById(i.organizationId)).toMatchObject({ ownerUserId: first, name: 'Olive Press' });
      });

      it('keeps the free plan’s business already in use open, and makes nothing for a closing account', async () => {
        const store = await makeStore();
        const userId = await person(store);
        const { organization } = await made(store, input(userId));
        await store.partnerProfiles.addFromTeam(added(userId));
        expect(await chosen(store, userId)).toEqual([organization.id]);
        expect(await store.partnerProfiles.addFromTeam(added(randomUUID()))).toEqual({ kind: 'owner_unavailable' });
        await close(store, userId);
        expect(await store.partnerProfiles.addFromTeam(added(userId))).toEqual({ kind: 'owner_unavailable' });
      });

      it.each(['files', 'papers'])('an erased business’s id waits until its files and papers are erased, its %s first, then can be used again', async (first_) => {
        const store = await makeStore();
        const first = await person(store);
        const i = added(first);
        await store.partnerProfiles.addFromTeam(i);
        expect(await store.partnerProfiles.hasLeftovers(i.organizationId)).toBe(false);
        await close(store, first);
        const due = new Date(later.getTime() + 60 * 86_400_000);
        expect(await store.accountPurge.claim(first, due)).not.toBeNull();
        expect((await store.accountPurge.purge(first, due))?.deleteProfileIds).toContain(i.organizationId);
        const again = async () => (await store.partnerProfiles.addFromTeam(added(await person(store), { organizationId: i.organizationId }))).kind;
        expect(await store.partnerProfiles.hasLeftovers(i.organizationId)).toBe(true);
        expect(await again()).toBe('kept_records');
        const files = () => store.accountPurge.finishStoragePurge(i.organizationId);
        const papers = () => store.paperCopies.settleErasure({ id: i.organizationId, tries: 1, result: 'done' });
        await (first_ === 'files' ? files : papers)();
        expect(await again()).toBe('kept_records');
        await (first_ === 'files' ? papers : files)();
        expect(await again()).toBe('created');
      });

      it('its retention log blocks the id: an old archive never stands for a new record’s documents', async () => {
        const store = await makeStore();
        const i = added(await person(store));
        await store.issuingRetention.record(i.organizationId, 'ARCHIVE_EXPORTED', { reference: 'SUP-1', documents: 1 }, at);
        expect(await store.partnerProfiles.addFromTeam(i)).toEqual({ kind: 'kept_records' });
      });

      it('what the law keeps of an erased business blocks its id, its details alone too', async () => {
        const store = await makeStore();
        const i = added(await person(store));
        const DETAILS = { legalName: 'Rana Haddad', vatId: '123456782', vatIdScheme: 'IL_VAT', country: 'IL', dealerType: 'LICENSED' as const, address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, defaultDocumentsPreference: 'ON_PAYMENT' as const, accent: null, signLine: false, signerName: null };
        await store.issuing.putIssuer(i.organizationId, DETAILS, null, at);
        expect(await store.partnerProfiles.addFromTeam(i)).toEqual({ kind: 'kept_records' });
        expect(await store.organizations.getById(i.organizationId)).toBeNull();
      });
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

    it('with MALAFAT_PAYS on, only a business whose Malafat grant runs does not count (MUT-2812)', async () => {
      const store = await makeStore();
      (store.billing as { malafatPays: boolean }).malafatPays = true;
      const connect = (organizationId: string) => store.integrations.connect({ organizationId, provider: 'MALAFAT', externalTenantId: `m-${unique()}`, displayName: 'M', connectedByApiKeyId: null, at });
      const userId = await person(store);
      const kept = (await made(store, input(userId))).organization.id;
      await connect(kept);
      await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: kept, tier: 'FIRM', reason: 'test', expiresAt: null, grantedBy: MALAFAT_GRANTED_BY, at, audit: [] });
      const unpaid = (await made(store, input(userId))).organization.id;
      await connect(unpaid);
      expect(await chosen(store, userId)).toEqual([]);
      await made(store, input(userId));
      expect(await chosen(store, userId)).toEqual([unpaid]);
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

    /** A firm run through Malafat: each person is seated with their role, in this order. `sync` runs it again with other roles or fewer people. */
    async function firm(store: LedgerStore, seats: Array<[string, 'PARTNER' | 'ASSOCIATE']>) {
      const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const tenantId = `m-${unique()}`;
      await store.integrations.connect({ organizationId: org.id, provider: 'MALAFAT', externalTenantId: tenantId, displayName: 'Firm', connectedByApiKeyId: null, at });
      const sync = (now: Array<[string, 'PARTNER' | 'ASSOCIATE']>) =>
        store.externalIdentities.syncMembers({ organizationId: org.id, tenantId, members: now.map(([userId, role]) => ({ subject: `s-${userId}`, email: `${userId}@firm.ps`, role })), at: later, audit: [] });
      await sync(seats);
      for (const [userId] of seats) await store.externalIdentities.claim({ provider: 'MALAFAT', tenantId, subject: `s-${userId}`, userId, at: later, audit: [] });
      return { id: org.id, sync };
    }
    const connectable = async (store: LedgerStore, userId: string) => (await store.partnerProfiles.listConnectable(userId)).map((o) => o.id);
    const pickOf = (ownerUserId: string, organizationId: string): ConnectOwnedProfileInput => ({ ownerUserId, organizationId, provider: 'MTHOOL', externalTenantId: `t-${unique()}`, displayName: 'F', requestId: null, at: later });

    it('MUT-2723: a firm’s named owner who is a partner lists and connects it, once; a co-owner does not', async () => {
      const store = await makeStore();
      const [main, partner] = [await person(store), await person(store)];
      const { id } = await firm(store, [[main, 'PARTNER'], [partner, 'PARTNER']]);
      expect((await store.organizations.getById(id))?.firmOwnerUserId).toBe(main);
      expect(await connectable(store, main)).toEqual([id]);
      expect(await connectable(store, partner)).toEqual([]);
      expect(await store.partnerProfiles.connectOwned(pickOf(partner, id))).toEqual({ kind: 'not_found' });
      const results = await Promise.all([1, 2].map(() => store.partnerProfiles.connectOwned(pickOf(main, id))));
      expect(results.map((r) => r.kind).sort()).toEqual(['connected', 'taken']);
      expect((await actions(store, id)).filter((a) => a === 'organization.partner_connected')).toHaveLength(1);
      // It stays a firm nobody created: no plan, cap or billing rule of a person's own business applies to it.
      expect(await store.organizations.getById(id)).toMatchObject({ ownerUserId: null, firmOwnerUserId: main });
    });

    it('MUT-2723: a named owner who is not a partner, and a firm with nobody in it, stay not found', async () => {
      const store = await makeStore();
      const userId = await person(store);
      const { id } = await firm(store, [[userId, 'ASSOCIATE']]);
      expect((await store.organizations.getById(id))?.firmOwnerUserId).toBe(userId);
      const empty = await ownerless(store, false);
      expect(await connectable(store, userId)).toEqual([]);
      for (const org of [id, empty]) expect(await store.partnerProfiles.connectOwned(pickOf(userId, org))).toEqual({ kind: 'not_found' });
    });

    it('MUT-2723: when the named owner changes, the former one loses it and the next partner gets it', async () => {
      const store = await makeStore();
      const [former, next] = [await person(store), await person(store)];
      const { id, sync } = await firm(store, [[former, 'PARTNER'], [next, 'PARTNER']]);
      await sync([[former, 'ASSOCIATE'], [next, 'PARTNER']]);
      expect((await store.organizations.getById(id))?.firmOwnerUserId).toBe(next);
      expect(await connectable(store, former)).toEqual([]);
      expect(await store.partnerProfiles.connectOwned(pickOf(former, id))).toEqual({ kind: 'not_found' });
      expect(await connectable(store, next)).toEqual([id]);
      expect(await store.partnerProfiles.connectOwned(pickOf(next, id))).toMatchObject({ kind: 'connected' });
    });

    it('MUT-2723: lists the businesses a person made beside the firm, oldest first, and never a shared or personal one', async () => {
      const store = await makeStore();
      const [userId, other] = [await person(store), await person(store)];
      const own = (await made(store, input(userId))).organization.id;
      const { id } = await firm(store, [[userId, 'PARTNER']]);
      const theirs = (await made(store, input(other))).organization.id;
      await store.memberships.grantOwner(userId, theirs, at, 5, { organizationId: theirs, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: userId, requestId: null });
      const listed = await store.partnerProfiles.listConnectable(userId);
      expect(listed.map((o) => o.id).sort()).toEqual([own, id].sort());
      expect(listed.map((o) => o.createdAt.getTime())).toEqual(listed.map((o) => o.createdAt.getTime()).sort((a, b) => a - b));
      expect(await store.partnerProfiles.connectOwned(pickOf(userId, theirs))).toEqual({ kind: 'not_found' });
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
