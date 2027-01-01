import { beforeEach, describe, expect, it } from 'vitest';
import type { CreateFirmInvitationInput, CreateUserInput, LedgerStore, MembershipRole } from '../ports.js';

/**
 * MUT-306 storage contract (ADR-099 amendment "invites"; MUT-298 plan §3):
 *  - an invitation is the pending state: no membership until it is accepted, and accept creates one with its role;
 *  - one PENDING invitation per firm and address (a second renews it), an expired one is replaced;
 *  - staff seats (BOOKKEEPER and SUBMITTER members plus live PENDING staff invitations) never pass `maxStaff`, even
 *    when two invitations race; owners never count;
 *  - only the invited address decides; a used, revoked or expired invitation can't be decided again;
 *  - signup creates the invited address's account only while no account holds it, and never accepts;
 *  - `memberships.removeMember` never leaves a firm without an OWNER and never removes an owned profile's creator.
 */
export function describeLedgerStoreFirmInvitationsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 9, minute, 0));
  const WEEK = 7 * 86_400_000;
  /** Token digests are unique across the shared test database, so each test makes its own. */
  const digest = () => `d${unique()}${unique()}${unique()}`.padEnd(64, '0');
  const OPERATOR = { actorId: null, requestId: 'req-mut306-admin' };
  const TERMS = { version: '2026-10-19', locale: 'en' as const, textSha256: 'a'.repeat(64), surface: 'portal' as const, clientRelease: null };
  const userInput = (organizationId?: string, email = `inv-${unique()}@studio.ps`): CreateUserInput => ({
    email,
    displayName: 'Lina Odeh',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    ...(organizationId ? { organizationId } : {}),
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });

  /** An operator firm with firm features on: Rana is its OWNER. */
  async function firm(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user: rana } = await store.users.create(userInput(org.id));
    const enabled = await store.organizations.setTeam(org.id, { enabled: true, ownerUserIds: [rana.id] }, at(1), OPERATOR);
    expect(enabled.kind).toBe('updated');
    return { org, rana };
  }

  const invite = (store: LedgerStore, organizationId: string, invitedByUserId: string, overrides: Partial<CreateFirmInvitationInput> = {}) =>
    store.firmInvitations.create({
      organizationId,
      email: `staff-${unique()}@studio.ps`,
      role: 'BOOKKEEPER',
      locale: 'en',
      invitedByUserId,
      tokenDigest: digest(),
      at: at(2),
      expiresAt: new Date(at(2).getTime() + WEEK),
      maxStaff: 5,
      auditFor: (i) => [{ organizationId: i.organizationId, actorType: 'USER', actorId: invitedByUserId, action: 'invitation.sent', entityType: 'firm_invitation', entityId: i.id, requestId: 'req' }],
      ...overrides,
    });

  const decide = (store: LedgerStore, invitationId: string, userId: string, decision: 'accept' | 'decline', minute = 5) =>
    store.firmInvitations.decide({
      invitationId,
      userId,
      decision,
      at: at(minute),
      auditFor: (i) => [{ organizationId: i.organizationId, actorType: 'USER', actorId: userId, action: `invitation.${decision}ed`, entityType: 'firm_invitation', entityId: i.id, requestId: 'req' }],
    });

  const audits = async (store: LedgerStore, organizationId: string, prefix: string) =>
    (await store.audit.list(organizationId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action.startsWith(prefix));

  const remove = (store: LedgerStore, organizationId: string, userId: string, actorId: string) =>
    store.memberships.removeMember({
      organizationId,
      userId,
      at: at(9),
      audit: { organizationId, actorType: 'USER', actorId, action: 'member.removed', entityType: 'user', entityId: userId, requestId: 'req' },
    });

  const KEYS = ['a', 'b', 'c', 'e', 'f', '9', '8'] as const;
  const D = {} as Record<(typeof KEYS)[number], string>;
  const fresh = () => {
    for (const k of KEYS) D[k] = digest();
  };

  describe(`${name} LedgerStore firm invitations contract (MUT-306)`, () => {
    beforeEach(fresh);
    it('is the pending state: no membership until accept, which creates it with the invited role and audits once', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      const { user: lina } = await store.users.create(userInput());
      const created = await invite(store, org.id, rana.id, { email: lina.email, role: 'SUBMITTER' });
      if (created.kind !== 'created') throw new Error(created.kind);
      expect(created.invitation).toMatchObject({ status: 'PENDING', role: 'SUBMITTER', email: lina.email, invitedByUserId: rana.id, decidedAt: null });
      expect(await store.memberships.find(lina.id, org.id)).toBeNull();
      expect(await store.firmInvitations.listPending(org.id)).toHaveLength(1);
      expect(await store.firmInvitations.listPendingForEmail(lina.email, at(3))).toHaveLength(1);
      expect(await store.firmInvitations.findByDigest(created.invitation.tokenDigest)).toMatchObject({ id: created.invitation.id });

      const accepted = await decide(store, created.invitation.id, lina.id, 'accept');
      expect(accepted).toMatchObject({ kind: 'accepted', invitation: { status: 'ACCEPTED', decidedByUserId: lina.id }, membership: { userId: lina.id, role: 'SUBMITTER' } });
      expect(await store.memberships.find(lina.id, org.id)).toMatchObject({ role: 'SUBMITTER' });
      expect(await store.firmInvitations.listPending(org.id)).toHaveLength(0);
      expect(await store.firmInvitations.listPendingForEmail(lina.email, at(6))).toHaveLength(0);
      expect((await audits(store, org.id, 'invitation.')).map((e) => e.action).sort()).toEqual(['invitation.accepted', 'invitation.sent']);
      // Single use: the same invitation can't be decided again.
      expect(await decide(store, created.invitation.id, lina.id, 'accept', 6)).toEqual({ kind: 'unusable', state: 'used' });
      expect(await decide(store, created.invitation.id, lina.id, 'decline', 6)).toEqual({ kind: 'unusable', state: 'used' });
    });

    it('lets only the invited address decide; decline leaves no membership', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      const { user: lina } = await store.users.create(userInput());
      const { user: stranger } = await store.users.create(userInput());
      const created = await invite(store, org.id, rana.id, { email: lina.email });
      if (created.kind !== 'created') throw new Error(created.kind);
      expect(await decide(store, created.invitation.id, stranger.id, 'accept')).toEqual({ kind: 'email_mismatch' });
      expect(await store.memberships.find(stranger.id, org.id)).toBeNull();
      expect(await decide(store, created.invitation.id, lina.id, 'decline')).toMatchObject({ kind: 'declined', invitation: { status: 'DECLINED' } });
      expect(await store.memberships.find(lina.id, org.id)).toBeNull();
      expect(await decide(store, '00000000-0000-4000-8000-000000000000', lina.id, 'accept')).toEqual({ kind: 'not_found' });
    });

    it('answers revoked and expired invitations with their state, and never accepts them', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      const { user: lina } = await store.users.create(userInput());
      const revokedOne = await invite(store, org.id, rana.id, { email: lina.email });
      if (revokedOne.kind !== 'created') throw new Error(revokedOne.kind);
      const revoked = await store.firmInvitations.revoke({ organizationId: org.id, invitationId: revokedOne.invitation.id, at: at(3), auditFor: () => [] });
      expect(revoked).toMatchObject({ status: 'REVOKED' });
      expect(await store.firmInvitations.revoke({ organizationId: org.id, invitationId: revokedOne.invitation.id, at: at(3), auditFor: () => [] })).toBeNull();
      expect(await decide(store, revokedOne.invitation.id, lina.id, 'accept')).toEqual({ kind: 'unusable', state: 'revoked' });

      const { user: omar } = await store.users.create(userInput());
      const shortLived = await invite(store, org.id, rana.id, { email: omar.email, expiresAt: at(4) });
      if (shortLived.kind !== 'created') throw new Error(shortLived.kind);
      expect(await decide(store, shortLived.invitation.id, omar.id, 'accept', 5)).toEqual({ kind: 'unusable', state: 'expired' });
      expect(await store.memberships.find(omar.id, org.id)).toBeNull();
      // Still listed for the owner (Resend or Revoke), never for the invitee.
      expect((await store.firmInvitations.listPending(org.id)).map((i) => i.id)).toEqual([shortLived.invitation.id]);
      expect(await store.firmInvitations.listPendingForEmail(omar.email, at(5))).toEqual([]);
    });

    it('keeps one PENDING invitation per address: a second renews it (new token, role, expiry), an expired one is replaced', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      const email = `twice-${unique()}@studio.ps`;
      const first = await invite(store, org.id, rana.id, { email, tokenDigest: D['a'] });
      if (first.kind !== 'created') throw new Error(first.kind);
      const second = await invite(store, org.id, rana.id, { email, role: 'SUBMITTER', tokenDigest: D['b'], at: at(3), expiresAt: new Date(at(3).getTime() + WEEK) });
      expect(second).toMatchObject({ kind: 'renewed', invitation: { id: first.invitation.id, role: 'SUBMITTER', tokenDigest: D['b'] } });
      expect(await store.firmInvitations.findByDigest(D['a'])).toBeNull();
      expect(await store.firmInvitations.listPending(org.id)).toHaveLength(1);

      const later = new Date(at(3).getTime() + WEEK + 60_000);
      const third = await invite(store, org.id, rana.id, { email, tokenDigest: D['c'], at: later, expiresAt: new Date(later.getTime() + WEEK) });
      if (third.kind !== 'created') throw new Error(third.kind);
      expect(third.invitation.id).not.toBe(first.invitation.id);
      expect(await store.firmInvitations.findById(first.invitation.id)).toMatchObject({ status: 'EXPIRED' });
      expect(await store.firmInvitations.listPending(org.id)).toHaveLength(1);
    });

    it('resends a pending invitation with a new token and expiry; the old token is gone', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      const created = await invite(store, org.id, rana.id, { tokenDigest: D['e'] });
      if (created.kind !== 'created') throw new Error(created.kind);
      const resent = await store.firmInvitations.resend({ organizationId: org.id, invitationId: created.invitation.id, tokenDigest: D['f'], at: at(4), expiresAt: new Date(at(4).getTime() + WEEK), maxStaff: 5, auditFor: () => [] });
      expect(resent).toMatchObject({ kind: 'resent', invitation: { tokenDigest: D['f'], expiresAt: new Date(at(4).getTime() + WEEK) } });
      expect(await store.firmInvitations.findByDigest(D['e'])).toBeNull();
      const other = await firm(store);
      expect(await store.firmInvitations.resend({ organizationId: other.org.id, invitationId: created.invitation.id, tokenDigest: digest(), at: at(4), expiresAt: at(50), maxStaff: 5, auditFor: () => [] })).toEqual({ kind: 'not_found' });
    });

    it('refuses an address already a member, where team features are off, and a Malafat-synced firm', async () => {
      const store = await makeStore();
      const { org, rana } = await firm(store);
      expect(await invite(store, org.id, rana.id, { email: rana.email })).toEqual({ kind: 'already_member' });
      const { user: plainOwner } = await store.users.create(userInput());
      const plainMade = await store.organizations.createOwned(plainOwner.id, { name: 'Plain', slug: `plain-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: plainOwner.id, requestId: 'req' });
      if (plainMade.kind !== 'created') throw new Error(plainMade.kind);
      // MUT-960: where team features are off is now an owned Business profile whose owner has no team access.
      const plain = plainMade.organization;
      expect(await invite(store, plain.id, plainOwner.id)).toEqual({ kind: 'not_firm' });
      const synced = await store.organizations.create({ name: 'Synced', slug: `synced-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      await store.externalIdentities.syncMembers({ organizationId: synced.id, tenantId: `t-${unique()}`, members: [], at: at(1), audit: [] });
      expect(await invite(store, synced.id, rana.id)).toEqual({ kind: 'managed_in_malafat' });
      expect(await invite(store, '00000000-0000-4000-8000-000000000000', rana.id)).toEqual({ kind: 'not_found' });
    });

    describe('staff seats', () => {
      it('counts staff members and live staff invitations, never owners, and refuses the seat past maxStaff', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        // Two staff members already, by the operator path.
        for (const role of ['BOOKKEEPER', 'SUBMITTER'] as MembershipRole[]) {
          const { user } = await store.users.create(userInput(org.id));
          if (role === 'SUBMITTER') {
            await store.memberships.setRole({ organizationId: org.id, userId: user.id, role, at: at(1), audit: { organizationId: org.id, actorType: 'ADMIN', actorId: null, action: 'membership.role_changed', entityType: 'user', entityId: user.id, requestId: null } });
          }
        }
        expect((await invite(store, org.id, rana.id, { maxStaff: 4 })).kind).toBe('created');
        expect((await invite(store, org.id, rana.id, { maxStaff: 4 })).kind).toBe('created');
        expect(await invite(store, org.id, rana.id, { maxStaff: 4 })).toEqual({ kind: 'seat_limit', used: 4, cap: 4 });
        // An OWNER invitation takes no seat; no limit (null) takes none either.
        expect((await invite(store, org.id, rana.id, { maxStaff: 4, role: 'OWNER' })).kind).toBe('created');
        expect((await invite(store, org.id, rana.id, { maxStaff: null })).kind).toBe('created');
      });

      it('frees a seat when an invitation is revoked or expires, and an expired one takes it back on resend', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const short = await invite(store, org.id, rana.id, { maxStaff: 1, expiresAt: at(3) });
        if (short.kind !== 'created') throw new Error(short.kind);
        expect(await invite(store, org.id, rana.id, { maxStaff: 1, at: at(2) })).toMatchObject({ kind: 'seat_limit' });
        const after = await invite(store, org.id, rana.id, { maxStaff: 1, at: at(4), expiresAt: at(60) });
        if (after.kind !== 'created') throw new Error(after.kind);
        expect(await store.firmInvitations.resend({ organizationId: org.id, invitationId: short.invitation.id, tokenDigest: D['9'], at: at(5), expiresAt: at(70), maxStaff: 1, auditFor: () => [] })).toEqual({
          kind: 'seat_limit',
          used: 1,
          cap: 1,
        });
        await store.firmInvitations.revoke({ organizationId: org.id, invitationId: after.invitation.id, at: at(6), auditFor: () => [] });
        expect((await store.firmInvitations.resend({ organizationId: org.id, invitationId: short.invitation.id, tokenDigest: D['8'], at: at(7), expiresAt: at(70), maxStaff: 1, auditFor: () => [] })).kind).toBe('resent');
      });

      it('never lets two concurrent invitations pass the limit', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const results = await Promise.all(Array.from({ length: 6 }, () => invite(store, org.id, rana.id, { maxStaff: 2 })));
        expect(results.filter((r) => r.kind === 'created')).toHaveLength(2);
        expect(results.filter((r) => r.kind === 'seat_limit')).toHaveLength(4);
        expect(await store.firmInvitations.listPending(org.id)).toHaveLength(2);
      });
    });

    describe('signup from an invitation', () => {
      const signup = (store: LedgerStore, tokenDigest: string, minute = 4) =>
        store.firmInvitations.signup({
          tokenDigest,
          at: at(minute),
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
          displayName: 'New Person',
          personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
          terms: TERMS,
          auditFor: () => [],
        });

      it('creates the invited address’s account, verified and ACTIVE, and leaves the invitation PENDING', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const email = `new-${unique()}@studio.ps`;
        const created = await invite(store, org.id, rana.id, { email });
        if (created.kind !== 'created') throw new Error(created.kind);
        const result = await signup(store, created.invitation.tokenDigest);
        if (result.kind !== 'created') throw new Error(result.kind);
        expect(result.user).toMatchObject({ email, status: 'ACTIVE', emailVerifiedAt: at(4) });
        expect(await store.memberships.find(result.user.id, org.id)).toBeNull();
        expect(await store.firmInvitations.findById(created.invitation.id)).toMatchObject({ status: 'PENDING' });
        // A second redeem of the same link finds the account: never a second account, never a password reset.
        expect(await signup(store, created.invitation.tokenDigest, 5)).toEqual({ kind: 'account_exists' });
        expect((await decide(store, created.invitation.id, result.user.id, 'accept', 6)).kind).toBe('accepted');
      });

      it('refuses an address that already has an account, and a dead or unknown link', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        const existing = await invite(store, org.id, rana.id, { email: lina.email });
        if (existing.kind !== 'created') throw new Error(existing.kind);
        expect(await signup(store, existing.invitation.tokenDigest)).toEqual({ kind: 'account_exists' });
        expect(await store.users.getById(lina.id)).toMatchObject({ passwordHash: lina.passwordHash });

        const dead = await invite(store, org.id, rana.id, { expiresAt: at(3) });
        if (dead.kind !== 'created') throw new Error(dead.kind);
        expect(await signup(store, dead.invitation.tokenDigest)).toEqual({ kind: 'unusable' });
        expect(await signup(store, digest())).toEqual({ kind: 'unusable' });
      });
    });

    describe('memberships.addFromTeam (MUT-1893)', () => {
      const add = (store: LedgerStore, organizationId: string, userId: string, actorId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER', maxStaff: number | null = null) =>
        store.memberships.addFromTeam({ organizationId, userId, role, at: at(3), maxStaff, audit: { organizationId, actorType: 'USER', actorId, action: 'membership.granted', entityType: 'user', entityId: userId, metadata: { via: 'team' }, requestId: 'req' } });

      it('gives a first role once, audited with it, and never changes one they hold', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        expect(await add(store, org.id, lina.id, rana.id, 'SUBMITTER')).toMatchObject({ kind: 'added', membership: { userId: lina.id, role: 'SUBMITTER' } });
        expect(await add(store, org.id, lina.id, rana.id, 'OWNER')).toEqual({ kind: 'already_member' });
        expect(await store.memberships.find(lina.id, org.id)).toMatchObject({ role: 'SUBMITTER' });
        expect((await audits(store, org.id, 'membership.granted')).filter((e) => e.entityId === lina.id)).toMatchObject([{ actorId: rana.id, metadata: { role: 'SUBMITTER', via: 'team' } }]);
      });

      it('refuses past the staff seats, pending invitations counted, and an owner takes none', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        await invite(store, org.id, rana.id, { email: 'waiting@example.test', role: 'SUBMITTER' });
        expect(await add(store, org.id, lina.id, rana.id, 'BOOKKEEPER', 1)).toMatchObject({ kind: 'seat_limit', cap: 1 });
        expect(await store.memberships.find(lina.id, org.id)).toBeNull();
        expect(await add(store, org.id, lina.id, rana.id, 'OWNER', 1)).toMatchObject({ kind: 'added' });
      });

      it('ends the person’s own open invitation, which takes no second seat', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        await invite(store, org.id, rana.id, { email: lina.email!, role: 'SUBMITTER' });
        expect(await add(store, org.id, lina.id, rana.id, 'BOOKKEEPER', 1)).toMatchObject({ kind: 'added' });
        expect(await store.firmInvitations.listPending(org.id)).toEqual([]);
        expect(await audits(store, org.id, 'invitation.revoked')).toHaveLength(1);
      });
    });

    describe('memberships.removeMember', () => {
      it('removes a member and audits it with their role; their records stay', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput(org.id));
        const expense = await store.expenses.create(
          { organizationId: org.id, occurredOn: '2026-12-01', amountMinor: 1_000n, currency: 'ILS', title: 'Taxi', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: lina.id },
          at(2),
        );
        expect(await remove(store, org.id, lina.id, rana.id)).toEqual({ kind: 'removed', role: 'BOOKKEEPER' });
        expect(await store.memberships.find(lina.id, org.id)).toBeNull();
        expect(await store.expenses.getById(org.id, expense.id)).toMatchObject({ createdByUserId: lina.id });
        const [event] = await audits(store, org.id, 'member.removed');
        expect(event).toMatchObject({ actorId: rana.id, entityId: lina.id, metadata: { role: 'BOOKKEEPER' } });
        expect(await remove(store, org.id, lina.id, rana.id)).toEqual({ kind: 'not_found' });
      });

      it('MUT-2781: every way back in pauses an address still here and clears a default naming it; having access already keeps both', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        // An operator can add an owner only to a business that has one.
        const owned = await store.organizations.createOwned(rana.id, { name: 'Studio', slug: `studio-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(0) }, 6, { actorId: rana.id, requestId: null });
        if (owned.kind !== 'created') throw new Error(owned.kind);
        const studioId = owned.organization.id;
        const audit = { organizationId: studioId, actorType: 'SYSTEM' as const, actorId: null, action: 'membership.granted', entityType: 'user', entityId: lina.id, metadata: { role: 'OWNER' }, requestId: null };
        const ways: Record<string, { organizationId: string; giveAccess: () => Promise<unknown> }> = {
          'a staff invitation': { organizationId: org.id, giveAccess: async () => {
            const sent = await invite(store, org.id, rana.id, { email: lina.email, tokenDigest: digest() });
            if (sent.kind !== 'created') throw new Error(sent.kind);
            expect((await decide(store, sent.invitation.id, lina.id, 'accept')).kind).toBe('accepted');
          } },
          'an operator': { organizationId: org.id, giveAccess: () => store.memberships.grant(lina.id, org.id, at(8)) },
          'an operator, as owner': { organizationId: studioId, giveAccess: async () => expect((await store.memberships.grantOwner(lina.id, studioId, at(8), 5, audit)).kind).toBe('granted') },
        };
        for (const [way, { organizationId, giveAccess }] of Object.entries(ways)) {
          const email = `lina-${unique()}@home.ps`;
          // Left behind by a removal made before MUT-2781: nothing has read it since, so it still says VERIFIED.
          const added = await store.receiptEmailSenders.add({ userId: lina.id, organizationId, email, emailKey: email, tokenDigest: null, tokenExpiresAt: null, at: at(7), max: 50, locale: 'en', verified: true, isAccountEmail: false });
          if (added.kind !== 'created') throw new Error(added.kind);
          await store.users.setProfilePreferences(lina.id, { defaultProfileId: organizationId }, at(7));
          await giveAccess();
          expect(await store.receiptEmailSenders.getById(added.sender.id), way).toMatchObject({ status: 'DISABLED', disabledReason: 'REMOVED' });
          expect((await store.users.getById(lina.id))?.defaultProfileId, way).toBeNull();

          await store.receiptEmailSenders.setProfile({ id: added.sender.id, organizationId, at: at(9) });
          await store.users.setProfilePreferences(lina.id, { defaultProfileId: organizationId }, at(9));
          await store.memberships.grant(lina.id, organizationId, at(10));
          expect(await store.receiptEmailSenders.getById(added.sender.id), way).toMatchObject({ status: 'VERIFIED' });
          expect((await store.users.getById(lina.id))?.defaultProfileId, way).toBe(organizationId);
          expect(await store.memberships.revoke(lina.id, organizationId), way).toBe(true);
        }
      });

      it('MUT-2781: leaving by yourself keeps your addresses, paused; removing someone never touches another person’s', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        const add = (userId: string, email: string) => store.receiptEmailSenders.add({ userId, organizationId: org.id, email, emailKey: email, tokenDigest: null, tokenExpiresAt: null, at: at(7), max: 50, locale: 'en', verified: true, isAccountEmail: false });
        await add(rana.id, `rana-${unique()}@home.ps`);
        await store.memberships.grant(lina.id, org.id, at(6));
        await add(lina.id, `lina-${unique()}@home.ps`);
        expect((await remove(store, org.id, lina.id, lina.id)).kind).toBe('removed');
        expect(await store.receiptEmailSenders.listForUser(lina.id)).toMatchObject([{ status: 'DISABLED', disabledReason: 'REMOVED' }]);
        await store.memberships.grant(lina.id, org.id, at(8));
        expect((await remove(store, org.id, lina.id, rana.id)).kind).toBe('removed');
        expect(await store.receiptEmailSenders.listForUser(lina.id)).toEqual([]);
        expect(await store.receiptEmailSenders.listForUser(rana.id)).toMatchObject([{ status: 'VERIFIED' }]);
      });

      it('MUT-2781: ends the person’s open invitations and deletes their receipts addresses with the membership', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: lina } = await store.users.create(userInput());
        const first = await invite(store, org.id, rana.id, { email: lina.email });
        if (first.kind !== 'created') throw new Error(first.kind);
        await decide(store, first.invitation.id, lina.id, 'accept');
        // An operator's grant can leave an invitation open to someone who is already a member.
        await store.memberships.revoke(lina.id, org.id);
        const open = await invite(store, org.id, rana.id, { email: lina.email, role: 'SUBMITTER', tokenDigest: D.b });
        if (open.kind !== 'created') throw new Error(open.kind);
        await store.memberships.grant(lina.id, org.id, at(6));
        await store.receiptEmailSenders.add({ userId: lina.id, organizationId: org.id, email: lina.email, emailKey: lina.email, tokenDigest: digest(), tokenExpiresAt: at(60), at: at(7), max: 5, locale: 'en', verified: false, isAccountEmail: false });
        expect(await store.receiptEmailSenders.listForUser(lina.id)).toHaveLength(1);

        expect((await remove(store, org.id, lina.id, rana.id)).kind).toBe('removed');
        expect(await store.firmInvitations.findById(open.invitation.id)).toMatchObject({ status: 'REVOKED' });
        expect(await store.receiptEmailSenders.listForUser(lina.id)).toEqual([]);

        // The team removed her earlier and MTB3A only copies it: kept, paused.
        await store.memberships.grant(lina.id, org.id, at(20));
        await store.receiptEmailSenders.add({ userId: lina.id, organizationId: org.id, email: lina.email, emailKey: lina.email, tokenDigest: digest(), tokenExpiresAt: at(60), at: at(21), max: 5, locale: 'en', verified: false, isAccountEmail: false });
        const copied = await store.memberships.removeMember({ organizationId: org.id, userId: lina.id, at: at(22), byTeam: true, audit: { organizationId: org.id, actorType: 'USER', actorId: rana.id, action: 'member.removed', entityType: 'user', entityId: lina.id, metadata: {}, requestId: null } });
        expect(copied.kind).toBe('removed');
        expect(await store.receiptEmailSenders.listForUser(lina.id)).toMatchObject([{ status: 'DISABLED', disabledReason: 'REMOVED' }]);
        expect((await audits(store, org.id, 'invitation.revoked')).map((e) => e.actorId)).toEqual([rana.id]);
      });

      it('never removes the last OWNER or an owned profile’s creator, and refuses where team features are off', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        expect(await remove(store, org.id, rana.id, rana.id)).toEqual({ kind: 'last_owner' });

        const { user: owner } = await store.users.create(userInput());
        const owned = await store.organizations.createOwned(owner.id, { name: 'Studio', slug: `s-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: owner.id, requestId: 'req' });
        if (owned.kind !== 'created') throw new Error(owned.kind);
        await store.organizations.setTeam(owned.organization.id, { enabled: true, ownerUserIds: [] }, at(2), OPERATOR);
        expect(await remove(store, owned.organization.id, owner.id, owner.id)).toEqual({ kind: 'creator' });

        const { user: plainOwner } = await store.users.create(userInput());
        const plainMade = await store.organizations.createOwned(plainOwner.id, { name: 'Plain', slug: `plain-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: plainOwner.id, requestId: 'req' });
        if (plainMade.kind !== 'created') throw new Error(plainMade.kind);
        // MUT-960: where team features are off is now an owned Business profile whose owner has no team access.
        const plain = plainMade.organization;
        const { user: member } = await store.users.create(userInput());
        await store.memberships.grant(member.id, plain.id, at(1));
        expect(await remove(store, plain.id, member.id, plainOwner.id)).toEqual({ kind: 'not_firm' });
        expect(await audits(store, org.id, 'member.')).toHaveLength(0);
      });

      it('lets one of two OWNERs go, but never both at once', async () => {
        const store = await makeStore();
        const { org, rana } = await firm(store);
        const { user: sami } = await store.users.create(userInput(org.id));
        await store.memberships.setRole({ organizationId: org.id, userId: sami.id, role: 'OWNER', at: at(2), audit: { organizationId: org.id, actorType: 'ADMIN', actorId: null, action: 'membership.role_changed', entityType: 'user', entityId: sami.id, requestId: null } });
        const results = await Promise.all([remove(store, org.id, rana.id, rana.id), remove(store, org.id, sami.id, sami.id)]);
        expect(results.map((r) => r.kind).sort()).toEqual(['last_owner', 'removed']);
        expect((await store.memberships.listByOrganization(org.id)).filter((m) => m.role === 'OWNER')).toHaveLength(1);
      });
    });
  });
}
