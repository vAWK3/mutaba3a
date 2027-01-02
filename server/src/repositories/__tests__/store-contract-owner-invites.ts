import { describe, expect, it } from 'vitest';
import { OWNER_INVITE_TTL_MS, ownerInviteAudit } from '../../co-owner-invites.js';
import { OWNERS_CEILING } from '../../co-owners.js';
import type { AuditEventInput, CreateUserInput, LedgerStore, UserRecord } from '../ports.js';

/**
 * MUT-1098 (ADR-387) storage contract: owner invites. Every seat change runs under the organization's row lock, so a
 * pending invite holds its seat against other invites, accepts and the operator grant; only the exact address accepts;
 * a used link says why. `concurrent` runs the races (Postgres only: the memory store is single-threaded).
 */
export function describeLedgerStoreOwnerInvitesContract(name: string, makeStore: () => Promise<LedgerStore>, options: { concurrent: boolean } = { concurrent: false }): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 9, minute, 0));
  const MAX = 3;
  const userInput = (displayName: string, email = `owner-${unique()}@studio.ps`): CreateUserInput => ({
    email,
    displayName,
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });
  const granted = (userId: string, organizationId: string): AuditEventInput => ({ organizationId, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: userId, metadata: { role: 'OWNER' }, requestId: 'req-grant' });

  async function sharedProfile(store: LedgerStore) {
    const creator = (await store.users.create(userInput('Basel Sader'))).user;
    const created = await store.organizations.createOwned(creator.id, { name: 'S&H', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: creator.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    return { creator, profile: created.organization };
  }

  const invite = (store: LedgerStore, creator: UserRecord, organizationId: string, email: string, minute = 2) =>
    store.ownerInvites.invite({
      organizationId,
      actorId: creator.id,
      actorEmail: creator.email,
      inviteEmail: email,
      locale: 'ar',
      tokenDigest: `digest-${unique()}-${unique()}`,
      at: at(minute),
      expiresAt: new Date(at(minute).getTime() + OWNER_INVITE_TTL_MS),
      auditFor: (i) => [ownerInviteAudit(i, 'owner_invite.invited', creator.id, 'req-invite')],
    });

  async function invited(store: LedgerStore, creator: UserRecord, organizationId: string, email: string, minute = 2) {
    const result = await invite(store, creator, organizationId, email, minute);
    if (result.kind !== 'created') throw new Error(`invite refused: ${result.kind}`);
    return result.invite;
  }

  const accept = (store: LedgerStore, tokenDigest: string, user: UserRecord, minute = 5) => store.ownerInvites.accept({ tokenDigest, userId: user.id, userEmail: user.email, at: at(minute), requestId: 'req-accept' });
  const auditOf = async (store: LedgerStore, organizationId: string, action: string) => (await store.audit.listByOrganization(organizationId, 200)).filter((e) => e.action === action);
  // The Postgres store also audits the creator's own OWNER grant when a profile is created; only the invite's grants count here.
  const inviteGrantsOf = async (store: LedgerStore, organizationId: string) => (await auditOf(store, organizationId, 'membership.granted')).filter((e) => e.metadata?.via === 'invite');
  /** Memberships planted past the invites (no seat check), until one seat is left under the ceiling an accept is held to (MUT-2634). */
  async function fillToLastSeat(store: LedgerStore, organizationId: string): Promise<void> {
    for (let n = (await ownersOf(store, organizationId)).length; n < OWNERS_CEILING - 1; n += 1) {
      await store.memberships.grant((await store.users.create(userInput(`Planted ${n}`))).user.id, organizationId, at(3));
    }
  }
  const ownersOf = async (store: LedgerStore, organizationId: string) => (await store.memberships.listOwnersOf([organizationId])).map((o) => o.userId);

  describe(`${name} LedgerStore owner invites contract (MUT-1098)`, () => {
    it('invites, then the exact address accepts: an OWNER membership, the invite ACCEPTED, audited in the same transaction', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const partner = (await store.users.create(userInput('Lina Haddad'))).user;
      const pending = await invited(store, creator, profile.id, partner.email);
      expect(pending).toMatchObject({ status: 'PENDING', kind: 'CO_OWNER', inviteEmail: partner.email, invitedByUserId: creator.id, locale: 'ar' });
      expect(await auditOf(store, profile.id, 'owner_invite.invited')).toHaveLength(1);
      const result = await accept(store, pending.tokenDigest!, partner);
      expect(result).toMatchObject({ kind: 'accepted', invite: { status: 'ACCEPTED', acceptedUserId: partner.id }, membership: { userId: partner.id, role: 'OWNER' }, endedAccountantGrantId: null });
      expect(await ownersOf(store, profile.id)).toContain(partner.id);
      expect(await inviteGrantsOf(store, profile.id)).toEqual([expect.objectContaining({ entityId: partner.id, metadata: expect.objectContaining({ role: 'OWNER', via: 'invite' }) })]);
      expect(await auditOf(store, profile.id, 'owner_invite.accepted')).toHaveLength(1);
      // A retry by the same person answers as the first did, and writes nothing more.
      expect(await accept(store, pending.tokenDigest!, partner, 6)).toMatchObject({ kind: 'already_accepted' });
      expect(await inviteGrantsOf(store, profile.id)).toHaveLength(1);
    });

    describe('an owner through Malafat (MUT-2863)', () => {
      const audit = (organizationId: string, userId: string): AuditEventInput => ({ organizationId, actorType: 'API_KEY', actorId: null, action: 'member.money_right_changed', entityType: 'user', entityId: userId, requestId: null });
      const makeOwner = (store: LedgerStore, organizationId: string, byUserId: string, userId: string, maxOwners = MAX) =>
        store.memberships.makeOwner({ organizationId, userId, uid: `uid-${userId}`, byUserId, at: at(3), maxOwners, audit: audit(organizationId, userId) });
      const lower = (store: LedgerStore, organizationId: string, userId: string, ownersOnTeam: string[]) =>
        store.memberships.lowerMoneyRight({ organizationId, userId, right: 'RECORD', ownersOnTeam, at: at(8), audit: audit(organizationId, userId) });
      async function withPartner(store: LedgerStore) {
        const { creator, profile } = await sharedProfile(store);
        const partner = (await store.users.create(userInput('Lina Haddad'))).user;
        await store.barmajiyatIdentities.link({ uid: `uid-${partner.id}`, userId: partner.id, proof: 'EMAIL', at: at(1), audit: [] });
        return { creator, profile, partner };
      }

      it('becomes less with the key, and a handover waiting for them ends', async () => {
        const store = await makeStore();
        const { creator, profile, partner } = await withPartner(store);
        expect(await makeOwner(store, profile.id, creator.id, partner.id)).toMatchObject({ kind: 'set', membership: { role: 'OWNER', ownerThroughMalafatAt: at(3) } });
        const asked = await store.ownerInvites.requestHandover({ organizationId: profile.id, actorId: creator.id, toUserId: partner.id, locale: 'en', tokenDigest: `digest-${unique()}`, at: at(4), expiresAt: new Date(at(4).getTime() + OWNER_INVITE_TTL_MS), requestId: null });
        if (asked.kind !== 'created') throw new Error(asked.kind);
        expect(await lower(store, profile.id, partner.id, [])).toEqual({ kind: 'owner' });
        // MUT-2880: an owner of another business is no owner left here.
        const { creator: elsewhere } = await sharedProfile(store);
        expect(await lower(store, profile.id, partner.id, [elsewhere.id])).toEqual({ kind: 'owner' });
        expect(await lower(store, profile.id, partner.id, [creator.id])).toMatchObject({ kind: 'set', from: 'OWNER', membership: { role: 'BOOKKEEPER' } });
        expect((await store.ownerInvites.findByDigest(asked.invite.tokenDigest!))?.status).toBe('CANCELLED');
        expect(await auditOf(store, profile.id, 'owner_invite.cancelled')).toHaveLength(1);
      });

      it('owns it in their own right once they accept the invitation they had, or the operator grants it', async () => {
        const store = await makeStore();
        for (const how of ['invitation', 'grant'] as const) {
          const { creator, profile, partner } = await withPartner(store);
          const pending = how === 'invitation' ? await invited(store, creator, profile.id, partner.email) : null;
          expect((await makeOwner(store, profile.id, creator.id, partner.id)).kind).toBe('set');
          if (pending) expect(await accept(store, pending.tokenDigest!, partner)).toMatchObject({ kind: 'accepted', membership: { role: 'OWNER' } });
          else await store.memberships.grantOwner(partner.id, profile.id, at(5), MAX, granted(partner.id, profile.id));
          expect((await store.memberships.find(partner.id, profile.id))?.ownerThroughMalafatAt).toBeUndefined();
          expect(await lower(store, profile.id, partner.id, [creator.id])).toEqual({ kind: 'owner' });
        }
      });

      it('is refused without a place, and by somebody who is not an owner', async () => {
        const store = await makeStore();
        const { creator, profile, partner } = await withPartner(store);
        await invited(store, creator, profile.id, 'a@studio.ps');
        expect(await makeOwner(store, profile.id, creator.id, partner.id, 2)).toEqual({ kind: 'owner_limit', used: 2, cap: 2 });
        const stranger = (await store.users.create(userInput('Sami'))).user;
        expect(await makeOwner(store, profile.id, stranger.id, partner.id)).toEqual({ kind: 'not_owner' });
        expect(await ownersOf(store, profile.id)).toEqual([creator.id]);
      });
    });

    it('refuses an accept from any address but the invited one (AC5)', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const other = (await store.users.create(userInput('Omar'))).user;
      const pending = await invited(store, creator, profile.id, 'lina@studio.ps');
      expect(await accept(store, pending.tokenDigest!, other)).toEqual({ kind: 'email_mismatch', inviteEmail: 'lina@studio.ps' });
      expect(await ownersOf(store, profile.id)).not.toContain(other.id);
      expect((await store.ownerInvites.findByDigest(pending.tokenDigest!))?.status).toBe('PENDING');
    });

    it('a pending invite holds its seat until accepted, declined, cancelled or expired (AC2)', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const a = await invited(store, creator, profile.id, 'a@studio.ps');
      await invited(store, creator, profile.id, 'b@studio.ps');
      expect(await invite(store, creator, profile.id, 'c@studio.ps')).toEqual({ kind: 'limit', count: MAX, limit: MAX });
      // The operator's grant counts the held seats too.
      const stranger = (await store.users.create(userInput('Sami'))).user;
      expect(await store.memberships.grantOwner(stranger.id, profile.id, at(3), MAX, granted(stranger.id, profile.id))).toEqual({ kind: 'limit', count: MAX });
      expect(await store.ownerInvites.decline({ tokenDigest: a.tokenDigest!, at: at(4), requestId: null })).toMatchObject({ kind: 'declined' });
      expect(await invite(store, creator, profile.id, 'c@studio.ps', 5)).toMatchObject({ kind: 'created' });
    });

    it('an expired invite frees its seat, shows as ended, and a re-invite to the address replaces it', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const old = await invited(store, creator, profile.id, 'a@studio.ps');
      await invited(store, creator, profile.id, 'b@studio.ps');
      const later = (minute: number) => new Date(old.expiresAt.getTime() + minute * 60_000);
      const again = await store.ownerInvites.invite({
        organizationId: profile.id, actorId: creator.id, actorEmail: creator.email, inviteEmail: 'a@studio.ps', locale: 'en', tokenDigest: `digest-${unique()}`,
        at: later(1), expiresAt: new Date(later(1).getTime() + OWNER_INVITE_TTL_MS), auditFor: () => [],
      });
      expect(again).toMatchObject({ kind: 'created', invite: { status: 'PENDING' } });
      const listed = await store.ownerInvites.listFor([profile.id]);
      expect(listed.map((i) => i.inviteEmail).sort()).toEqual(['a@studio.ps', 'b@studio.ps']);
      expect((await store.ownerInvites.findByDigest(old.tokenDigest!))).toMatchObject({ status: 'CANCELLED', dismissedAt: later(1) });
      // The replaced link says it was cancelled.
      const partner = (await store.users.create(userInput('A', `a2-${unique()}@studio.ps`))).user;
      expect(await store.ownerInvites.accept({ tokenDigest: old.tokenDigest!, userId: partner.id, userEmail: partner.email, at: later(2), requestId: null })).toEqual({ kind: 'unusable', reason: 'cancelled' });
    });

    it('a used, declined, cancelled or expired link answers with its own reason (AC6)', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const lina = (await store.users.create(userInput('Lina'))).user;
      const used = await invited(store, creator, profile.id, lina.email);
      await accept(store, used.tokenDigest!, lina);
      const omar = (await store.users.create(userInput('Omar'))).user;
      const cancelled = await invited(store, creator, profile.id, omar.email, 6);
      expect(await store.ownerInvites.end({ organizationId: profile.id, inviteId: cancelled.id, actorId: creator.id, at: at(7), requestId: null })).toMatchObject({ kind: 'cancelled' });
      expect(await accept(store, cancelled.tokenDigest!, omar, 8)).toEqual({ kind: 'unusable', reason: 'cancelled' });
      const sami = (await store.users.create(userInput('Sami'))).user;
      const declined = await invited(store, creator, profile.id, sami.email, 9);
      await store.ownerInvites.decline({ tokenDigest: declined.tokenDigest!, at: at(10), requestId: null });
      expect(await accept(store, declined.tokenDigest!, sami, 11)).toEqual({ kind: 'unusable', reason: 'declined' });
      expect(await store.ownerInvites.decline({ tokenDigest: declined.tokenDigest!, at: at(12), requestId: null })).toEqual({ kind: 'unusable', reason: 'declined' });
      expect(await accept(store, used.tokenDigest!, omar, 13)).toEqual({ kind: 'unusable', reason: 'used' });
      expect(await accept(store, 'digest-nobody-has', omar, 13)).toEqual({ kind: 'unusable', reason: 'not_found' });
      expect(await store.ownerInvites.accept({ tokenDigest: declined.tokenDigest!, userId: sami.id, userEmail: sami.email, at: new Date(declined.expiresAt.getTime() + 1), requestId: null })).toEqual({ kind: 'unusable', reason: 'declined' });
    });

    it('expires: an accept after 14 days answers expired and grants nothing', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const lina = (await store.users.create(userInput('Lina'))).user;
      const pending = await invited(store, creator, profile.id, lina.email);
      expect(await store.ownerInvites.accept({ tokenDigest: pending.tokenDigest!, userId: lina.id, userEmail: lina.email, at: pending.expiresAt, requestId: null })).toEqual({ kind: 'unusable', reason: 'expired' });
      expect(await ownersOf(store, profile.id)).not.toContain(lina.id);
    });

    it('cancel frees the seat and is audited; dismiss removes a declined or ended row; nothing else ends', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const a = await invited(store, creator, profile.id, 'a@studio.ps');
      const b = await invited(store, creator, profile.id, 'b@studio.ps');
      const end = (id: string, minute: number) => store.ownerInvites.end({ organizationId: profile.id, inviteId: id, actorId: creator.id, at: at(minute), requestId: 'req-end' });
      expect(await end(a.id, 3)).toMatchObject({ kind: 'cancelled', invite: { status: 'CANCELLED' } });
      expect(await auditOf(store, profile.id, 'owner_invite.cancelled')).toHaveLength(1);
      expect(await end(a.id, 4)).toEqual({ kind: 'not_found' });
      await store.ownerInvites.decline({ tokenDigest: b.tokenDigest!, at: at(5), requestId: null });
      expect((await store.ownerInvites.listFor([profile.id])).map((i) => [i.id, i.status])).toEqual([[b.id, 'DECLINED']]);
      expect(await end(b.id, 6)).toMatchObject({ kind: 'dismissed' });
      expect(await store.ownerInvites.listFor([profile.id])).toEqual([]);
      // Another profile's invite is not this profile's to end.
      const other = await sharedProfile(store);
      const theirs = await invited(store, other.creator, other.profile.id, 'c@studio.ps');
      expect(await end(theirs.id, 7)).toEqual({ kind: 'not_found' });
      // An ended (expired) row is dismissed, and never blocks a later invite.
      const c = await invited(store, creator, profile.id, 'd@studio.ps', 8);
      expect(await store.ownerInvites.end({ organizationId: profile.id, inviteId: c.id, actorId: creator.id, at: new Date(c.expiresAt.getTime() + 1), requestId: null })).toMatchObject({ kind: 'dismissed' });
      expect(await store.ownerInvites.listFor([profile.id])).toEqual([]);
    });

    it('refuses the invite rules under the lock: main owner only, owners, other roles, disabled accounts, live invites', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const lina = (await store.users.create(userInput('Lina'))).user;
      const pending = await invited(store, creator, profile.id, lina.email);
      expect(await invite(store, creator, profile.id, lina.email, 3)).toEqual({ kind: 'already_invited' });
      await accept(store, pending.tokenDigest!, lina);
      expect(await invite(store, creator, profile.id, lina.email, 6)).toEqual({ kind: 'already_owner' });
      expect(await invite(store, creator, profile.id, creator.email, 6)).toEqual({ kind: 'self_invite' });
      // A co-owner may not invite.
      expect(await store.ownerInvites.invite({ organizationId: profile.id, actorId: lina.id, actorEmail: lina.email, inviteEmail: 'x@studio.ps', locale: 'en', tokenDigest: `d-${unique()}`, at: at(7), expiresAt: at(59), auditFor: () => [] })).toEqual({ kind: 'not_creator' });
      // Firm staff hold another role.
      await store.organizations.setTeam(profile.id, { enabled: true, ownerUserIds: [] }, at(8), { actorId: null, requestId: null });
      const staff = (await store.users.create(userInput('Rami'))).user;
      await store.memberships.grant(staff.id, profile.id, at(8));
      expect(await invite(store, creator, profile.id, staff.email, 9)).toEqual({ kind: 'role_conflict', role: 'BOOKKEEPER' });
      expect(await auditOf(store, profile.id, 'owner_invite.invited')).toHaveLength(1);
    });

    it('refuses the built-in personal profile and an owned Personal one', async () => {
      const store = await makeStore();
      const { user: creator, personalOrganization } = await store.users.create(userInput('Basel'));
      expect(await invite(store, creator, personalOrganization.id, 'x@studio.ps')).toEqual({ kind: 'personal_profile' });
      const home = await store.organizations.createOwned(creator.id, { name: 'Home', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'PERSONAL', at: at(1) }, 6, { actorId: creator.id, requestId: null });
      if (home.kind !== 'created') throw new Error('cap');
      expect(await invite(store, creator, home.organization.id, 'x@studio.ps')).toEqual({ kind: 'not_business' });
    });

    it('ends the accepter’s accountant grant on the profile in the same transaction (AC5)', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const hadi = (await store.users.create(userInput('Hadi'))).user;
      const grant = await store.accountantGrants.invite({ organizationId: profile.id, inviteEmail: hadi.email, locale: 'en', invitedByUserId: creator.id, tokenDigest: `acc-${unique()}`, at: at(2), expiresAt: at(59), max: 5, auditFor: () => [] });
      if (grant.kind !== 'created') throw new Error('grant');
      await store.accountantGrants.accept({ tokenDigest: grant.grant.tokenDigest!, accountantUserId: hadi.id, at: at(3), auditFor: () => [] });
      const pending = await invited(store, creator, profile.id, hadi.email, 4);
      expect(await accept(store, pending.tokenDigest!, hadi)).toMatchObject({ kind: 'accepted', endedAccountantGrantId: grant.grant.id });
      expect(await store.accountantGrants.findActive(hadi.id, profile.id)).toBeNull();
      expect(await auditOf(store, profile.id, 'accountant.left')).toEqual([expect.objectContaining({ entityId: grant.grant.id, metadata: { reason: 'became_owner' } })]);
    });

    it('signs up from the invite: an ACTIVE account, its personal profile and the OWNER membership; refused once the address has an account', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const newcomer = `new.partner.${unique()}@studio.ps`;
      const pending = await invited(store, creator, profile.id, newcomer);
      const signup = (minute: number) =>
        store.ownerInvites.signupAndAccept({
          tokenDigest: pending.tokenDigest!,
          at: at(minute),
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
          displayName: 'New Partner',
          personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
          terms: { version: '2026-10-19', locale: 'ar', textSha256: 'a'.repeat(64), surface: 'portal', clientRelease: null },
          trialStartsAt: at(minute),
          requestId: 'req-signup',
        });
      const created = await signup(5);
      expect(created).toMatchObject({ kind: 'created', user: { email: newcomer, status: 'ACTIVE', locale: 'ar' }, invite: { status: 'ACCEPTED' } });
      if (created.kind !== 'created') throw new Error('signup');
      expect(await ownersOf(store, profile.id)).toContain(created.user.id);
      expect(await store.memberships.find(created.user.id, created.personalOrganization.id)).not.toBeNull();
      expect(await signup(6)).toEqual({ kind: 'account_exists' });
    });

    it('a closing account cancels its pending invites (AC8)', async () => {
      const store = await makeStore();
      const { creator, profile } = await sharedProfile(store);
      const pending = await invited(store, creator, profile.id, 'a@studio.ps');
      const session = await store.sessions.create({ userId: creator.id, kind: 'cookie', tokenDigest: `s-${unique()}`, at: at(3), idleExpiresAt: at(59), absoluteExpiresAt: at(59), userAgent: null });
      await store.users.requestClosure({ userId: creator.id, at: at(4), deleteAfter: at(59), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      expect(await store.ownerInvites.findByDigest(pending.tokenDigest!)).toMatchObject({ status: 'CANCELLED' });
      expect(await auditOf(store, profile.id, 'owner_invite.cancelled')).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ reason: 'account_closing' }) })]);
    });

    if (options.concurrent) {
      it('two invites at the last seat: exactly one is created (row lock)', async () => {
        const store = await makeStore();
        const { creator, profile } = await sharedProfile(store);
        await invited(store, creator, profile.id, 'a@studio.ps');
        const results = await Promise.all(['b@studio.ps', 'c@studio.ps', 'd@studio.ps'].map((email) => invite(store, creator, profile.id, email, 3)));
        expect(results.filter((r) => r.kind === 'created')).toHaveLength(1);
        expect(results.filter((r) => r.kind === 'limit')).toHaveLength(2);
      });

      it('an invite and an operator grant at the last seat: never past the cap', async () => {
        const store = await makeStore();
        const { creator, profile } = await sharedProfile(store);
        await invited(store, creator, profile.id, 'a@studio.ps');
        const sami = (await store.users.create(userInput('Sami'))).user;
        const [inv, grant] = await Promise.all([invite(store, creator, profile.id, 'b@studio.ps', 3), store.memberships.grantOwner(sami.id, profile.id, at(3), MAX, granted(sami.id, profile.id))]);
        expect([inv.kind === 'created', grant.kind === 'granted'].filter(Boolean)).toHaveLength(1);
      });

      it('one invite accepted twice at once (two devices): one membership, one audit row', async () => {
        const store = await makeStore();
        const { creator, profile } = await sharedProfile(store);
        const lina = (await store.users.create(userInput('Lina'))).user;
        const pending = await invited(store, creator, profile.id, lina.email);
        const results = await Promise.all([accept(store, pending.tokenDigest!, lina), accept(store, pending.tokenDigest!, lina)]);
        expect(results.map((r) => r.kind).sort()).toEqual(['accepted', 'already_accepted']);
        expect(await inviteGrantsOf(store, profile.id)).toHaveLength(1);
      });

      it('two accepts at the last seat of an over-subscribed profile: one wins (row lock)', async () => {
        const store = await makeStore();
        const { creator, profile } = await sharedProfile(store);
        const lina = (await store.users.create(userInput('Lina'))).user;
        const omar = (await store.users.create(userInput('Omar'))).user;
        const a = await invited(store, creator, profile.id, lina.email);
        const b = await invited(store, creator, profile.id, omar.email);
        await fillToLastSeat(store, profile.id);
        const results = await Promise.all([accept(store, a.tokenDigest!, lina), accept(store, b.tokenDigest!, omar)]);
        expect(results.filter((r) => r.kind === 'accepted')).toHaveLength(1);
        expect(results.filter((r) => r.kind === 'limit')).toHaveLength(1);
        expect(await ownersOf(store, profile.id)).toHaveLength(OWNERS_CEILING);
      });
    } else {
      it('two accepts at the last seat of an over-subscribed profile: the first wins, the second is refused', async () => {
        const store = await makeStore();
        const { creator, profile } = await sharedProfile(store);
        const lina = (await store.users.create(userInput('Lina'))).user;
        const omar = (await store.users.create(userInput('Omar'))).user;
        const a = await invited(store, creator, profile.id, lina.email);
        const b = await invited(store, creator, profile.id, omar.email);
        await fillToLastSeat(store, profile.id);
        expect(await accept(store, a.tokenDigest!, lina)).toMatchObject({ kind: 'accepted' });
        expect(await accept(store, b.tokenDigest!, omar)).toEqual({ kind: 'limit', count: OWNERS_CEILING });
        expect(await ownersOf(store, profile.id)).toHaveLength(OWNERS_CEILING);
      });
    }
  });
}
