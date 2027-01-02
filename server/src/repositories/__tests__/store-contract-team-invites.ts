import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ACCOUNTANT_REQUEST_LIMITS } from '../../accountants/requests.js';
import type { LedgerStore, OpenTeamInviteInput } from '../ports.js';

/** MUT-2892 contract: opening a Barmajiyat Team accountant invitation behaves the same in memory and on Postgres (accountants/team-offer.ts). */
export function describeTeamInviteStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const DAY = 86_400_000;
  const MINUTE = 60_000;
  const T = new Date('2027-01-02T09:00:00Z');
  const at = (ms: number) => new Date(T.getTime() + ms);

  async function person(store: LedgerStore) {
    const key = randomUUID().slice(0, 12);
    const email = `t-${key}@team-invites.ps`;
    const { user, personalOrganization } = await store.users.create({ email, displayName: 'Hadi', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${key}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T });
    return { user, email, org: personalOrganization };
  }
  const setup = async () => {
    const store = await makeStore();
    const owner = await person(store);
    const hadi = await person(store);
    const row = { id: randomUUID(), expiresAt: at(14 * DAY), uid: 'uid-hadi' };
    const open = (now: Date, over: Partial<OpenTeamInviteInput> = {}) =>
      store.accountantGrants.openTeamInvite({ organizationId: owner.org.id, inviteEmail: hadi.email, accountantUserId: hadi.user.id, invite: row, canWrite: false, locale: 'ar', invitedByUserId: owner.user.id, tokenDigest: randomUUID().replaceAll('-', ''), at: now, expiresAt: new Date(now.getTime() + 30 * MINUTE), max: 5, auditFor: () => [], ...over });
    const own = (now: Date, tokenDigest = randomUUID().replaceAll('-', ''), email = hadi.email) =>
      store.accountantGrants.invite({ organizationId: owner.org.id, inviteEmail: email, locale: 'ar', invitedByUserId: owner.user.id, tokenDigest, at: now, expiresAt: new Date(now.getTime() + 14 * DAY), max: 5, auditFor: () => [] });
    const accept = (tokenDigest: string, now: Date) => store.accountantGrants.accept({ tokenDigest, accountantUserId: hadi.user.id, at: now, auditFor: () => [] });
    return { store, owner, hadi, row, open, own, accept };
  };

  describe(`${name} opened Team invitations (MUT-2892)`, () => {
    it('opens one row, and opening it again moves its token, end and level', async () => {
      const s = await setup();
      const first = (await s.open(at(0)))!;
      expect(first).toMatchObject({ status: 'PENDING', canWrite: false, teamInviteId: s.row.id, teamInviteUid: 'uid-hadi', teamInviteExpiresAt: s.row.expiresAt });
      const again = (await s.open(at(DAY), { canWrite: true, invite: { ...s.row, expiresAt: at(15 * DAY) } }))!;
      expect(again).toMatchObject({ id: first.id, canWrite: true, teamInviteExpiresAt: at(15 * DAY), inviteExpiresAt: at(DAY + 30 * MINUTE) });
      expect(await s.store.accountantGrants.findByDigest(first.tokenDigest!)).toBeNull();
      expect(await s.store.accountantGrants.listByOrganization(s.owner.org.id)).toEqual([]);
    });

    it('two at once leave one row', async () => {
      const s = await setup();
      const both = await Promise.all([s.open(at(0)), s.open(at(0))]);
      expect(new Set(both.map((g) => g!.id)).size).toBe(1);
    });

    it('accepted it is over: not while active, not once removed, and again only when sent after that', async () => {
      const s = await setup();
      const grant = (await s.open(at(0)))!;
      expect(await s.accept(grant.tokenDigest!, at(MINUTE))).toMatchObject({ kind: 'accepted', grant: { canWrite: false } });
      expect(await s.store.accountantGrants.listByOrganization(s.owner.org.id)).toHaveLength(1);
      const resent = { ...s.row, expiresAt: at(16 * DAY) };
      expect(await s.open(at(2 * DAY), { invite: resent })).toBeNull();
      await s.store.accountantGrants.revoke({ organizationId: s.owner.org.id, grantId: grant.id, at: at(3 * DAY), auditFor: () => [] });
      for (const invite of [s.row, resent, { ...s.row, id: randomUUID() }]) expect(await s.open(at(3 * DAY + MINUTE), { invite })).toBeNull();
      expect(await s.open(at(4 * DAY), { invite: { ...s.row, expiresAt: at(18 * DAY) } })).toMatchObject({ status: 'PENDING' });
    });

    it('declined it is over', async () => {
      const s = await setup();
      const grant = (await s.open(at(0)))!;
      await s.store.accountantGrants.declineInvite({ grantId: grant.id, inviteEmail: s.hadi.email, at: at(MINUTE), auditFor: () => [] });
      expect(await s.open(at(DAY))).toBeNull();
    });

    it('gives way to the owner’s own invite, and takes over one that ran out', async () => {
      const s = await setup();
      const opened = (await s.open(at(0)))!;
      expect((await s.own(at(MINUTE))).kind).toBe('created');
      expect(await s.store.accountantGrants.findByDigest(opened.tokenDigest!)).toBeNull();
      expect(await s.open(at(2 * MINUTE))).toBeNull();
      const t = await setup();
      await t.own(at(-20 * DAY));
      expect(await t.open(at(0))).toMatchObject({ status: 'PENDING', teamInviteId: t.row.id });
    });

    it('one that ran out does not stand in the way of the accountant’s own request', async () => {
      const s = await setup();
      const opened = (await s.open(at(0)))!;
      const asked = await s.store.accountantRequests.create({ id: randomUUID(), accountantUserId: s.hadi.user.id, targetEmail: s.owner.email, targetEmailDigest: `d-${s.owner.email}`, targetUserId: null, note: null, locale: 'ar', at: at(DAY), expiresAt: at(15 * DAY), limits: ACCOUNTANT_REQUEST_LIMITS, auditFor: () => [] });
      if (asked.kind !== 'created') throw new Error('not created');
      const accepted = await s.store.accountantRequests.accept({ requestId: asked.request.id, userId: s.owner.user.id, email: s.owner.email, organizationIds: [s.owner.org.id], accountantEmail: s.hadi.email, at: at(2 * DAY), maxPerProfile: 5, auditFor: () => [] });
      expect(accepted).toMatchObject({ kind: 'accepted', granted: [{ status: 'ACTIVE', origin: 'ACCOUNTANT_REQUEST', teamInviteId: null }] });
      expect(await s.store.accountantGrants.findByDigest(opened.tokenDigest!)).toBeNull();
    });

    it('a refused invite of the owner’s own leaves it open', async () => {
      const s = await setup();
      const opened = (await s.open(at(0)))!;
      for (let i = 0; i < 2; i++) await s.own(at(0), undefined, `y${i}-${randomUUID()}@team-invites.ps`);
      expect(await s.store.accountantGrants.invite({ organizationId: s.owner.org.id, inviteEmail: s.hadi.email, locale: 'ar', invitedByUserId: s.owner.user.id, tokenDigest: randomUUID(), at: at(MINUTE), expiresAt: at(14 * DAY), max: 2, auditFor: () => [] })).toEqual({ kind: 'limit', count: 2 });
      expect(await s.store.accountantGrants.findByDigest(opened.tokenDigest!)).toMatchObject({ status: 'PENDING' });
    });

    it('ends with the person’s access, whatever address it was sent to', async () => {
      const s = await setup();
      const uid = `uid-${randomUUID()}`;
      await s.store.barmajiyatIdentities.link({ uid, userId: s.hadi.user.id, proof: 'EMAIL', at: at(0), audit: [] });
      const other = (await s.open(at(0), { inviteEmail: `other-${randomUUID()}@team-invites.ps`, accountantUserId: null, invite: { ...s.row, uid } }))!;
      const digest = randomUUID().replaceAll('-', '');
      await s.own(at(MINUTE), digest);
      const accepted = await s.accept(digest, at(2 * MINUTE));
      if (accepted.kind !== 'accepted') throw new Error(accepted.kind);
      await s.store.accountantGrants.revoke({ organizationId: s.owner.org.id, grantId: accepted.grant.id, at: at(3 * MINUTE), auditFor: () => [] });
      expect(await s.store.accountantGrants.findByDigest(other.tokenDigest!)).toBeNull();
    });

    it('keeps the most accountants a profile may have', async () => {
      const s = await setup();
      for (let i = 0; i < 2; i++) await s.own(at(0), undefined, `x${i}-${randomUUID()}@team-invites.ps`);
      expect(await s.open(at(0), { max: 2 })).toBeNull();
      expect(await s.open(at(0), { max: 3 })).not.toBeNull();
      // Its own open row is not counted against it.
      expect(await s.open(at(MINUTE), { max: 3 })).not.toBeNull();
    });
  });
}
