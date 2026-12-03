import { describe, expect, it } from 'vitest';
import { OWNER_INVITE_TTL_MS, ownerInviteAudit } from '../../co-owner-invites.js';
import { profileOwnerOf } from '../../personal-profile.js';
import { closureDeadline } from '../../accounts/closure.js';
import type { AuditEventInput, CreateUserInput, HandOverInput, LedgerStore, UserRecord } from '../ports.js';

/**
 * MUT-834 (ADR-387 amendment) storage contract: the main owner hands a co-owned profile over. One primitive under the
 * organization's row lock moves `ownerUserId`, keeps the old main owner as an OWNER member and audits
 * `organization.owner_transferred`; a requested handover (Q2 = B) is a HANDOVER owner invite the co-owner answers.
 * `concurrent` runs the races (Postgres only: the memory store is single-threaded).
 */
export function describeLedgerStoreHandoverContract(name: string, makeStore: () => Promise<LedgerStore>, options: { concurrent: boolean } = { concurrent: false }): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 9, minute, 0));
  const userInput = (displayName: string): CreateUserInput => ({
    email: `owner-${unique()}@studio.ps`,
    displayName,
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });
  const granted = (userId: string, organizationId: string): AuditEventInput => ({ organizationId, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: userId, metadata: { role: 'OWNER' }, requestId: 'req-grant' });

  /** A Business profile Basel created, with Lina as a co-owner. */
  async function coOwned(store: LedgerStore) {
    const made = await store.users.create(userInput('Basel Sader'));
    const creator = made.user;
    const partner = (await store.users.create(userInput('Lina Haddad'))).user;
    const created = await store.organizations.createOwned(creator.id, { name: 'S&H', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: creator.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    const profile = created.organization;
    const grant = await store.memberships.grantOwner(partner.id, profile.id, at(1), 3, granted(partner.id, profile.id));
    if (grant.kind !== 'granted') throw new Error(`grant refused: ${grant.kind}`);
    return { creator, partner, profile, personal: made.personalOrganization };
  }

  const handOver = (store: LedgerStore, input: Partial<HandOverInput> & Pick<HandOverInput, 'organizationId' | 'toUserId'>) =>
    store.memberships.handOver({ fromUserId: null, maxOwnedProfiles: 6, businessCap: null, reason: 'operator', at: at(3), actor: { actorType: 'ADMIN', actorId: null, requestId: 'req-handover' }, ...input });

  const request = (store: LedgerStore, creator: UserRecord, organizationId: string, toUserId: string, minute = 2) =>
    store.ownerInvites.requestHandover({ organizationId, actorId: creator.id, toUserId, locale: 'ar', tokenDigest: `digest-${unique()}-${unique()}`, at: at(minute), expiresAt: new Date(at(minute).getTime() + OWNER_INVITE_TTL_MS), requestId: 'req-request' });

  async function requested(store: LedgerStore, creator: UserRecord, organizationId: string, toUserId: string, minute = 2) {
    const result = await request(store, creator, organizationId, toUserId, minute);
    if (result.kind !== 'created') throw new Error(`request refused: ${result.kind}`);
    return result.invite;
  }

  const answer = (store: LedgerStore, inviteId: string, user: UserRecord, verdict: 'accept' | 'decline', extra: { minute?: number; maxOwnedProfiles?: number; businessCap?: number | null } = {}) =>
    store.ownerInvites.answerHandover({ by: { inviteId }, userId: user.id, answer: verdict, at: at(extra.minute ?? 5), maxOwnedProfiles: extra.maxOwnedProfiles ?? 6, businessCap: extra.businessCap ?? null, requestId: 'req-answer' });

  const mainOwnerOf = async (store: LedgerStore, organizationId: string) => profileOwnerOf((await store.organizations.getById(organizationId))!);
  const ownersOf = async (store: LedgerStore, organizationId: string) => (await store.memberships.listOwnersOf([organizationId])).map((o) => o.userId);
  const transfersOf = async (store: LedgerStore, organizationId: string) => (await store.audit.listByOrganization(organizationId, 200)).filter((e) => e.action === 'organization.owner_transferred');

  describe(`${name} LedgerStore handover contract (MUT-834)`, () => {
    it('hands over at once: the co-owner is the main owner, the old one stays an OWNER member and may then leave (AC3, AC6)', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const result = await handOver(store, { organizationId: profile.id, toUserId: partner.id });
      expect(result).toMatchObject({ kind: 'handed_over', fromUserId: creator.id, organization: { ownerUserId: partner.id } });
      expect(await mainOwnerOf(store, profile.id)).toBe(partner.id);
      expect(await ownersOf(store, profile.id)).toEqual(expect.arrayContaining([creator.id, partner.id]));
      expect(await transfersOf(store, profile.id)).toEqual([expect.objectContaining({ actorType: 'ADMIN', metadata: { fromUserId: creator.id, toUserId: partner.id, reason: 'operator' } })]);
      // The old main owner is a co-owner now: they leave like one, and the new main owner removes like one.
      expect(await store.memberships.removeOwner({ organizationId: profile.id, userId: creator.id, actorId: creator.id, at: at(6), requestId: null })).toEqual({ kind: 'removed', reason: 'left' });
      expect(await ownersOf(store, profile.id)).toEqual([partner.id]);
      // Billing follows ownerUserId: the profile counts among the new main owner's owned profiles.
      expect(await store.organizations.countOwnedBy(partner.id)).toBe(2);
      expect(await store.organizations.countOwnedBy(creator.id)).toBe(1);
    });

    it('refuses: not the main owner, not a co-owner, the personal profile (AC1)', async () => {
      const store = await makeStore();
      const { creator, partner, profile, personal } = await coOwned(store);
      const stranger = (await store.users.create(userInput('Omar'))).user;
      expect(await handOver(store, { organizationId: profile.id, toUserId: partner.id, fromUserId: partner.id })).toEqual({ kind: 'not_creator' });
      expect(await handOver(store, { organizationId: profile.id, toUserId: stranger.id })).toEqual({ kind: 'not_co_owner' });
      expect(await handOver(store, { organizationId: profile.id, toUserId: creator.id })).toEqual({ kind: 'not_co_owner' });
      expect(await handOver(store, { organizationId: personal.id, toUserId: partner.id })).toEqual({ kind: 'not_co_ownable' });
      expect(await mainOwnerOf(store, profile.id)).toBe(creator.id);
      expect(await transfersOf(store, profile.id)).toEqual([]);
    });

    it("checks the receiver's caps at the boundary: PROFILE_LIMIT and the plan's businesses (AC2)", async () => {
      const store = await makeStore();
      const { partner, profile } = await coOwned(store);
      // Lina owns her personal profile only: 1 owned, 0 businesses.
      expect(await handOver(store, { organizationId: profile.id, toUserId: partner.id, maxOwnedProfiles: 1 })).toEqual({ kind: 'profile_limit', count: 1, limit: 1 });
      expect(await handOver(store, { organizationId: profile.id, toUserId: partner.id, businessCap: 0 })).toEqual({ kind: 'plan_limit', used: 0, cap: 0 });
      expect(await handOver(store, { organizationId: profile.id, toUserId: partner.id, maxOwnedProfiles: 2, businessCap: 1 })).toMatchObject({ kind: 'handed_over' });
    });

    it('a requested handover (Q2 = B): pending until the co-owner takes over; the main owner keeps every right until then (AC4)', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      expect(pending).toMatchObject({ kind: 'HANDOVER', status: 'PENDING', targetUserId: partner.id, inviteEmail: partner.email, invitedByUserId: creator.id });
      expect(await mainOwnerOf(store, profile.id)).toBe(creator.id);
      expect((await store.ownerInvites.listFor([profile.id])).map((i) => i.id)).toEqual([pending.id]);
      // One at a time.
      expect(await request(store, creator, profile.id, partner.id, 3)).toEqual({ kind: 'handover_pending' });
      const accepted = await answer(store, pending.id, partner, 'accept');
      expect(accepted).toMatchObject({ kind: 'accepted', fromUserId: creator.id, invite: { status: 'ACCEPTED', acceptedUserId: partner.id } });
      expect(await mainOwnerOf(store, profile.id)).toBe(partner.id);
      expect(await ownersOf(store, profile.id)).toEqual(expect.arrayContaining([creator.id, partner.id]));
      expect(await transfersOf(store, profile.id)).toEqual([expect.objectContaining({ actorType: 'USER', actorId: partner.id, metadata: { fromUserId: creator.id, toUserId: partner.id, reason: 'handover' } })]);
      // A retry answers as the first did and writes nothing more.
      expect(await answer(store, pending.id, partner, 'accept', { minute: 6 })).toMatchObject({ kind: 'already_accepted' });
      expect(await transfersOf(store, profile.id)).toHaveLength(1);
      // The new main owner has the creator's rights: a new handover back is theirs to ask.
      expect(await request(store, creator, profile.id, partner.id, 7)).toEqual({ kind: 'not_creator' });
      expect(await request(store, partner, profile.id, creator.id, 7)).toMatchObject({ kind: 'created' });
    });

    it('only the co-owner asked answers; the request refuses non-co-owners and non-main-owners', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const stranger = (await store.users.create(userInput('Omar'))).user;
      expect(await request(store, partner, profile.id, creator.id)).toEqual({ kind: 'not_creator' });
      expect(await request(store, creator, profile.id, stranger.id)).toEqual({ kind: 'not_co_owner' });
      const pending = await requested(store, creator, profile.id, partner.id);
      expect(await answer(store, pending.id, stranger, 'accept')).toEqual({ kind: 'not_target', inviteEmail: partner.email });
      expect(await answer(store, pending.id, creator, 'accept')).toEqual({ kind: 'not_target', inviteEmail: partner.email });
      expect(await mainOwnerOf(store, profile.id)).toBe(creator.id);
    });

    it('caps at accept leave the request open; decline and cancel end it; an ended one says why (AC2, AC4)', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      expect(await answer(store, pending.id, partner, 'accept', { businessCap: 0 })).toEqual({ kind: 'plan_limit', used: 0, cap: 0 });
      expect((await store.ownerInvites.findByDigest(pending.tokenDigest!))?.status).toBe('PENDING');
      expect(await answer(store, pending.id, partner, 'decline')).toMatchObject({ kind: 'declined', invite: { status: 'DECLINED' } });
      expect(await answer(store, pending.id, partner, 'accept', { minute: 6 })).toEqual({ kind: 'unusable', reason: 'declined' });
      // A new request is allowed after a decline, and the declined row leaves the list.
      const again = await requested(store, creator, profile.id, partner.id, 7);
      expect((await store.ownerInvites.listFor([profile.id])).map((i) => i.id)).toEqual([again.id]);
      expect(await store.ownerInvites.end({ organizationId: profile.id, inviteId: again.id, actorId: creator.id, at: at(8), requestId: null })).toMatchObject({ kind: 'cancelled' });
      expect(await answer(store, again.id, partner, 'accept', { minute: 9 })).toEqual({ kind: 'unusable', reason: 'cancelled' });
      expect(await mainOwnerOf(store, profile.id)).toBe(creator.id);
    });

    it('ends after 14 days; a new request replaces the ended one', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      const late = await store.ownerInvites.answerHandover({ by: { inviteId: pending.id }, userId: partner.id, answer: 'accept', at: new Date(pending.expiresAt.getTime() + 1), maxOwnedProfiles: 6, businessCap: null, requestId: null });
      expect(late).toEqual({ kind: 'unusable', reason: 'expired' });
      const later = new Date(pending.expiresAt.getTime() + 60_000);
      const again = await store.ownerInvites.requestHandover({ organizationId: profile.id, actorId: creator.id, toUserId: partner.id, locale: 'en', tokenDigest: `digest-${unique()}`, at: later, expiresAt: new Date(later.getTime() + OWNER_INVITE_TTL_MS), requestId: null });
      expect(again).toMatchObject({ kind: 'created' });
    });

    it('removing the receiver, or the receiver leaving, ends a pending handover to them (A4)', async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      expect(await store.memberships.removeOwner({ organizationId: profile.id, userId: partner.id, actorId: partner.id, at: at(4), requestId: null })).toEqual({ kind: 'removed', reason: 'left' });
      expect((await store.ownerInvites.findByDigest(pending.tokenDigest!))?.status).toBe('CANCELLED');
      expect((await store.audit.listByOrganization(profile.id, 200)).filter((e) => e.action === 'owner_invite.cancelled')).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ kind: 'HANDOVER', reason: 'receiver_removed' }) })]);
    });

    it("the operator's immediate handover ends a pending request", async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      expect(await handOver(store, { organizationId: profile.id, toUserId: partner.id })).toMatchObject({ kind: 'handed_over' });
      expect((await store.ownerInvites.findByDigest(pending.tokenDigest!))?.status).toBe('CANCELLED');
    });

    it("the account purge passes the profile on through the handover's writes, ending a pending request (AC5)", async () => {
      const store = await makeStore();
      const { creator, partner, profile } = await coOwned(store);
      const pending = await requested(store, creator, profile.id, partner.id);
      const closedAt = at(10);
      const session = await store.sessions.create({ userId: creator.id, tokenDigest: `digest-${unique()}`, kind: 'cookie', at: closedAt, idleExpiresAt: at(59), absoluteExpiresAt: at(59), userAgent: null });
      await store.users.requestClosure({ userId: creator.id, at: closedAt, deleteAfter: closureDeadline(closedAt), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(closureDeadline(closedAt).getTime() + 1);
      await store.accountPurge.claim(creator.id, due);
      await store.accountPurge.purge(creator.id, due);
      expect(await mainOwnerOf(store, profile.id)).toBe(partner.id);
      expect((await store.ownerInvites.findByDigest(pending.tokenDigest!))?.status).toBe('CANCELLED');
      expect((await transfersOf(store, profile.id)).map((e) => e.metadata?.reason)).toEqual(['account_deleted']);
    });

    it('an audit helper names the request without its address', () => {
      const row = ownerInviteAudit({ id: 'i', organizationId: 'o', kind: 'HANDOVER' }, 'owner_invite.invited', 'u', null);
      expect(JSON.stringify(row)).not.toContain('@');
    });

    if (options.concurrent) {
      it('a handover racing an invite accept and a removal: the row lock queues them (AC7)', async () => {
        const store = await makeStore();
        const { creator, partner, profile } = await coOwned(store);
        const third = (await store.users.create(userInput('Omar'))).user;
        const invite = await store.ownerInvites.invite({
          organizationId: profile.id, actorId: creator.id, actorEmail: creator.email, inviteEmail: third.email, locale: 'en', tokenDigest: `digest-${unique()}`, at: at(2),
          expiresAt: new Date(at(2).getTime() + OWNER_INVITE_TTL_MS), auditFor: () => [],
        });
        if (invite.kind !== 'created') throw new Error(invite.kind);
        const pending = await requested(store, creator, profile.id, partner.id, 2);
        const [handed, joined, removed] = await Promise.all([
          answer(store, pending.id, partner, 'accept'),
          store.ownerInvites.accept({ tokenDigest: invite.invite.tokenDigest!, userId: third.id, userEmail: third.email, at: at(5), requestId: null }),
          store.memberships.removeOwner({ organizationId: profile.id, userId: partner.id, actorId: creator.id, at: at(5), requestId: null }),
        ]);
        expect(joined).toMatchObject({ kind: 'accepted' });
        // Either the removal came first (the request ended, Basel stays main owner) or the handover did (Basel is no
        // longer the main owner, so he can't remove Lina).
        if (handed.kind === 'accepted') {
          expect(removed).toEqual({ kind: 'not_creator' });
          expect(await mainOwnerOf(store, profile.id)).toBe(partner.id);
        } else {
          expect(handed).toEqual({ kind: 'unusable', reason: 'cancelled' });
          expect(removed).toEqual({ kind: 'removed', reason: 'removed' });
          expect(await mainOwnerOf(store, profile.id)).toBe(creator.id);
        }
        expect(await transfersOf(store, profile.id)).toHaveLength(handed.kind === 'accepted' ? 1 : 0);
      });
    }
  });
}
