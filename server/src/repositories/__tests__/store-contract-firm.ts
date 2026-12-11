import { describe, expect, it } from 'vitest';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-300, MUT-960 storage contract: the admin team switch (ADR-512 retired the firm flag and its request). On an
 * owned Business profile it grants or revokes the owner's `team_access` (ownership untouched); on an operator firm
 * (always a team) it names the owners. Enabling writes roles: the profile's owner and co-owners, or the named owners
 * of an operator firm, OWNER; every other member BOOKKEEPER. Each write audits in its own transaction; a write that
 * changes nothing writes no audit row. Outside an invitation a membership is BOOKKEEPER where a team is on (firm.ts `roleForNewMembership`), else OWNER.
 */
export function describeLedgerStoreFirmContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 9, 20, 9, minute, 0));
  const CAP = 6;
  const userInput = (organizationId?: string): CreateUserInput => ({
    email: `firm-${unique()}@studio.ps`,
    displayName: 'Rana Saleh',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    ...(organizationId ? { organizationId } : {}),
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });
  const USER_AUDIT = (userId: string) => ({ actorId: userId, requestId: 'req-mut300' });
  const OPERATOR = { actorId: null, requestId: 'req-mut300-admin' };

  async function ownedBusiness(store: LedgerStore, profileType: 'PERSONAL' | 'BUSINESS' = 'BUSINESS') {
    const { user, personalOrganization } = await store.users.create(userInput());
    const result = await store.organizations.createOwned(
      user.id,
      { name: 'Studio', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType, at: at(1) },
      CAP,
      USER_AUDIT(user.id),
    );
    if (result.kind !== 'created') throw new Error(`expected created, got ${result.kind}`);
    return { user, personalOrganization, profile: result.organization };
  }

  async function operatorFirm(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user: rana } = await store.users.create(userInput(org.id));
    const { user: omar } = await store.users.create(userInput(org.id));
    return { org, rana, omar };
  }

  const firmAudit = async (store: LedgerStore, organizationId: string) =>
    (await store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.filter((e) => e.action.startsWith('firm.'));

  describe(`${name} LedgerStore team switch contract (MUT-300, MUT-960)`, () => {
    const teamAccess = async (store: LedgerStore, userId: string) => (await store.features.activeFor(userId)).includes('team_access');

    it('gives a membership made outside an invitation OWNER, or BOOKKEEPER where a team is on (D3, MUT-960)', async () => {
      const store = await makeStore();
      const { user, profile, personalOrganization } = await ownedBusiness(store);
      expect(await store.memberships.find(user.id, profile.id)).toMatchObject({ role: 'OWNER' });
      expect(await store.memberships.find(user.id, personalOrganization.id)).toMatchObject({ role: 'OWNER' });
      const { user: lina } = await store.users.create(userInput());
      expect((await store.memberships.grant(lina.id, profile.id, at(2))).membership).toMatchObject({ role: 'OWNER' });
      await store.organizations.setTeam(profile.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR);
      const { user: sami } = await store.users.create(userInput());
      expect((await store.memberships.grant(sami.id, profile.id, at(4))).membership).toMatchObject({ role: 'BOOKKEEPER' });
      // An operator firm: its first member owns it; later ones are staff until the operator says otherwise.
      const { org, rana } = await operatorFirm(store);
      expect(await store.memberships.find(rana.id, org.id)).toMatchObject({ role: 'OWNER' });
      const { user: nour } = await store.users.create(userInput());
      expect((await store.memberships.grant(nour.id, org.id, at(4))).membership).toMatchObject({ role: 'BOOKKEEPER' });
      const { memberships } = await store.users.create(userInput(org.id));
      expect(memberships.map((m) => m.role)).toEqual(['OWNER', 'BOOKKEEPER']);
    });

    it('turns an owned Business profile\'s team on through its owner\'s team_access: ownership kept, no version bump', async () => {
      const store = await makeStore();
      const { user, profile } = await ownedBusiness(store);
      expect(await teamAccess(store, user.id)).toBe(false);
      const result = await store.organizations.setTeam(profile.id, { enabled: true, ownerUserIds: ['ignored-for-owned'] }, at(3), OPERATOR);
      expect(result).toMatchObject({ kind: 'updated', changed: true, organization: { ownerUserId: user.id, profileType: 'BUSINESS', version: profile.version } });
      expect(await teamAccess(store, user.id)).toBe(true);
      expect(await store.organizations.countOwnedBy(user.id)).toBe(2);
      expect(await store.memberships.find(user.id, profile.id)).toMatchObject({ role: 'OWNER' });
      const events = await firmAudit(store, profile.id);
      expect(events.map((e) => e.action)).toEqual(['firm.enabled']);
      expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: null, metadata: { ownerUserIds: [user.id] } });
    });

    it('treats an owner who already holds team_access as on, and turns it off by revoking it', async () => {
      const store = await makeStore();
      const { user, profile } = await ownedBusiness(store);
      await store.features.grant({ userId: user.id, feature: 'team_access', grantedBy: 'admin', at: at(2), audit: [] });
      expect(await store.organizations.setTeam(profile.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR)).toMatchObject({ kind: 'updated', changed: false });
      expect(await store.organizations.setTeam(profile.id, { enabled: false }, at(4), OPERATOR)).toMatchObject({ kind: 'updated', changed: true });
      expect(await teamAccess(store, user.id)).toBe(false);
      expect(await store.organizations.setTeam(profile.id, { enabled: false }, at(5), OPERATOR)).toMatchObject({ kind: 'updated', changed: false });
      expect((await firmAudit(store, profile.id)).map((e) => e.action)).toEqual(['firm.disabled']);
    });

    it('names an operator firm\'s owners: they OWNER, every other member BOOKKEEPER; disabling changes nothing', async () => {
      const store = await makeStore();
      const { org, rana, omar } = await operatorFirm(store);
      const result = await store.organizations.setTeam(org.id, { enabled: true, ownerUserIds: [rana.id] }, at(3), OPERATOR);
      expect(result).toMatchObject({ kind: 'updated', changed: true });
      expect(await store.memberships.find(rana.id, org.id)).toMatchObject({ role: 'OWNER' });
      expect(await store.memberships.find(omar.id, org.id)).toMatchObject({ role: 'BOOKKEEPER' });
      expect(await store.organizations.setTeam(org.id, { enabled: false }, at(5), OPERATOR)).toMatchObject({ kind: 'updated', changed: false });
      expect(await store.memberships.find(omar.id, org.id)).toMatchObject({ role: 'BOOKKEEPER' });
      expect((await firmAudit(store, org.id)).map((e) => e.action)).toEqual(['firm.enabled']);
      expect((await firmAudit(store, org.id))[0]).toMatchObject({ metadata: { ownerUserIds: [rana.id] } });
    });

    it('keeps an owned profile\'s co-owners OWNER when its team goes on (MUT-373)', async () => {
      const store = await makeStore();
      const { user, profile } = await ownedBusiness(store);
      const { user: partner } = await store.users.create(userInput());
      await store.memberships.grant(partner.id, profile.id, at(2));
      await store.organizations.setTeam(profile.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR);
      expect(await store.memberships.find(user.id, profile.id)).toMatchObject({ role: 'OWNER' });
      expect(await store.memberships.find(partner.id, profile.id)).toMatchObject({ role: 'OWNER' });
    });

    it('refuses an operator firm with no owner named, or an owner who is not a member, writing nothing', async () => {
      const store = await makeStore();
      const { org, rana, omar } = await operatorFirm(store);
      const { user: stranger } = await store.users.create(userInput());
      expect(await store.organizations.setTeam(org.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR)).toEqual({ kind: 'owners_required' });
      expect(await store.organizations.setTeam(org.id, { enabled: true, ownerUserIds: [rana.id, stranger.id] }, at(3), OPERATOR)).toEqual({ kind: 'not_a_member', userIds: [stranger.id] });
      expect(await store.memberships.find(omar.id, org.id)).toMatchObject({ role: 'BOOKKEEPER' });
      expect(await firmAudit(store, org.id)).toHaveLength(0);
    });

    it('refuses the built-in personal profile, an owned Personal profile and an unknown one', async () => {
      const store = await makeStore();
      const { user, personalOrganization } = await ownedBusiness(store);
      expect(await store.organizations.setTeam(personalOrganization.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR)).toEqual({ kind: 'personal_profile' });
      const { profile: ownedPersonal } = await ownedBusiness(store, 'PERSONAL');
      expect(await store.organizations.setTeam(ownedPersonal.id, { enabled: true, ownerUserIds: [] }, at(3), OPERATOR)).toEqual({ kind: 'not_business' });
      expect(await store.organizations.setTeam('00000000-0000-4000-8000-000000000000', { enabled: false }, at(3), OPERATOR)).toEqual({ kind: 'not_found' });
      expect(await teamAccess(store, user.id)).toBe(false);
    });
  });
}
