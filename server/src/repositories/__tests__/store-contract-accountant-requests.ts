import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ACCOUNTANT_REQUEST_LIMITS } from '../../accountants/requests.js';
import type { CreateAccountantRequestInput, LedgerStore } from '../ports.js';

/**
 * MUT-2001 (ADR-626) contract: an accountant's requests behave the same in memory and on Postgres. Create with the
 * limits counted in the table (a day, an address a week, the cool-off after a decline), the open request answered once,
 * the keyset list, cancel and resend, the person's pending list binding by address, accept per profile (skips, an owner's
 * own invite reused, origin ACCOUNTANT_REQUEST) and decline, and the owner invites addressed to an accountant. The
 * Postgres store is shared with other suites, so each check reads only what it wrote (its own people, its own year).
 */
export function describeAccountantRequestStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1900 + Math.floor(Math.random() * 45);
  const at = (day: number, hour = 9) => new Date(Date.UTC(year, 2, day, hour));
  const DAY = 86_400_000;

  async function person(store: LedgerStore, displayName = 'Rana Haddad') {
    const email = `r-${unique()}@requests.ps`;
    const { user, personalOrganization } = await store.users.create({ email, displayName, passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
    return { user, org: personalOrganization, email };
  }

  const request = (accountantUserId: string, email: string, now: Date, over: Partial<CreateAccountantRequestInput> = {}): CreateAccountantRequestInput => ({
    id: randomUUID(),
    accountantUserId,
    targetEmail: email,
    targetEmailDigest: `d-${email}`,
    targetUserId: null,
    note: 'Hello',
    locale: 'ar',
    at: now,
    expiresAt: new Date(now.getTime() + 14 * DAY),
    limits: ACCOUNTANT_REQUEST_LIMITS,
    auditFor: () => [],
    ...over,
  });

  describe(`${name} accountant requests (MUT-2001)`, () => {
    it('creates a PENDING request; a second send to the same address while it is live answers the open one and writes nothing', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const first = await store.accountantRequests.create(request(accountant.user.id, 'a@x.ps', at(2)));
      expect(first).toMatchObject({ kind: 'created', request: { status: 'PENDING', targetEmail: 'a@x.ps', note: 'Hello' } });
      const again = await store.accountantRequests.create(request(accountant.user.id, 'a@x.ps', at(2, 10)));
      expect(again.kind).toBe('open');
      if (again.kind === 'open' && first.kind === 'created') expect(again.request.id).toBe(first.request.id);
      expect(await store.accountantRequests.listForAccountant({ accountantUserId: accountant.user.id, since: at(1), limit: 10 })).toHaveLength(1);
    });

    it('counts 5 sends to one address a week and 30 a day, and refuses for 7 days after a decline', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const client = await person(store);
      // Five sends to one address over five days (each cancelled so the next is new).
      for (let d = 0; d < 5; d++) {
        const r = await store.accountantRequests.create(request(accountant.user.id, client.email, at(2 + d)));
        expect(r.kind).toBe('created');
        if (r.kind === 'created') await store.accountantRequests.cancel({ accountantUserId: accountant.user.id, id: r.request.id, at: at(2 + d, 10), auditFor: () => [] });
      }
      const sixth = await store.accountantRequests.create(request(accountant.user.id, client.email, at(7)));
      expect(sixth).toMatchObject({ kind: 'limited' });
      // The oldest send leaves the week on day 9 at 09:00.
      if (sixth.kind === 'limited') expect(sixth.retryAfterSeconds).toBe((at(9).getTime() - at(7).getTime()) / 1000);
      expect((await store.accountantRequests.create(request(accountant.user.id, client.email, at(9, 10)))).kind).toBe('created');

      const busy = await person(store, 'Busy Office');
      for (let i = 0; i < 30; i++) expect((await store.accountantRequests.create(request(busy.user.id, `n${i}-${unique()}@x.ps`, new Date(at(3).getTime() + i * 60_000)))).kind).toBe('created');
      expect((await store.accountantRequests.create(request(busy.user.id, `late-${unique()}@x.ps`, at(3, 12)))).kind).toBe('limited');
      expect((await store.accountantRequests.create(request(busy.user.id, `late-${unique()}@x.ps`, at(4, 10)))).kind).toBe('created');
    });

    it('the person lists requests to their address (binding them), accepts per profile and the accountant then is refused 7 days after a decline', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const client = await person(store);
      const created = await store.accountantRequests.create(request(accountant.user.id, client.email, at(2)));
      if (created.kind !== 'created') throw new Error('not created');
      // Someone else's address sees nothing.
      const stranger = await person(store);
      expect(await store.accountantRequests.listPendingForTarget({ userId: stranger.user.id, email: stranger.email, at: at(3) })).toHaveLength(0);
      const mine = await store.accountantRequests.listPendingForTarget({ userId: client.user.id, email: client.email, at: at(3) });
      expect(mine.map((r) => r.id)).toEqual([created.request.id]);
      expect(mine[0]!.targetUserId).toBe(client.user.id);
      // A stranger can't answer it.
      expect(await store.accountantRequests.decline({ requestId: created.request.id, userId: stranger.user.id, email: stranger.email, at: at(3), auditFor: () => [] })).toBeNull();

      const accepted = await store.accountantRequests.accept({
        requestId: created.request.id, userId: client.user.id, email: client.email, organizationIds: [client.org.id], accountantEmail: accountant.email, at: at(3), maxPerProfile: 3, auditFor: () => [],
      });
      expect(accepted).toMatchObject({ kind: 'accepted', request: { status: 'ACCEPTED' }, skipped: [] });
      if (accepted?.kind !== 'accepted') throw new Error('not accepted');
      expect(accepted.granted[0]).toMatchObject({ organizationId: client.org.id, accountantUserId: accountant.user.id, status: 'ACTIVE', origin: 'ACCOUNTANT_REQUEST', invitedByUserId: client.user.id });
      expect(await store.accountantGrants.findActive(accountant.user.id, client.org.id)).toMatchObject({ origin: 'ACCOUNTANT_REQUEST' });
      // Answered: no second answer.
      expect(await store.accountantRequests.decline({ requestId: created.request.id, userId: client.user.id, email: client.email, at: at(3), auditFor: () => [] })).toBeNull();

      // A second request to the same person: the profile already shared is skipped.
      const second = await store.accountantRequests.create(request(accountant.user.id, client.email, at(4)));
      if (second.kind !== 'created') throw new Error('not created');
      const again = await store.accountantRequests.accept({
        requestId: second.request.id, userId: client.user.id, email: client.email, organizationIds: [client.org.id], accountantEmail: accountant.email, at: at(4), maxPerProfile: 3, auditFor: () => [],
      });
      expect(again).toMatchObject({ kind: 'accepted', granted: [], skipped: [{ organizationId: client.org.id, reason: 'already' }] });

      // Decline, then the cool-off.
      const third = await store.accountantRequests.create(request(accountant.user.id, client.email, at(5)));
      if (third.kind !== 'created') throw new Error('not created');
      expect(await store.accountantRequests.decline({ requestId: third.request.id, userId: client.user.id, email: client.email, at: at(5, 10), auditFor: () => [] })).toMatchObject({ status: 'DECLINED' });
      expect(await store.accountantRequests.create(request(accountant.user.id, client.email, at(6)))).toMatchObject({ kind: 'limited' });
    });

    it('accept skips a profile at the per-profile limit, reuses the owner’s own pending invite to the accountant, and expired requests can’t be answered', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const client = await person(store);
      // The owner already invited this accountant by mail: accepting the request activates that invite.
      const invited = await store.accountantGrants.invite({ organizationId: client.org.id, inviteEmail: accountant.email, locale: 'ar', invitedByUserId: client.user.id, tokenDigest: `t-${unique()}`, expiresAt: at(20), at: at(2), max: 3, auditFor: () => [] });
      expect(invited.kind).toBe('created');
      const created = await store.accountantRequests.create(request(accountant.user.id, client.email, at(2)));
      if (created.kind !== 'created' || invited.kind !== 'created') throw new Error('setup');
      const accepted = await store.accountantRequests.accept({
        requestId: created.request.id, userId: client.user.id, email: client.email, organizationIds: [client.org.id], accountantEmail: accountant.email, at: at(3), maxPerProfile: 3, auditFor: () => [],
      });
      expect(accepted).toMatchObject({ kind: 'accepted', granted: [{ id: invited.grant.id, status: 'ACTIVE', origin: 'OWNER_INVITE' }] });

      const other = await person(store);
      const full = await person(store);
      for (let i = 0; i < 2; i++) await store.accountantGrants.invite({ organizationId: full.org.id, inviteEmail: `o${i}-${unique()}@x.ps`, locale: 'ar', invitedByUserId: full.user.id, tokenDigest: `t-${unique()}`, expiresAt: at(20), at: at(2), max: 3, auditFor: () => [] });
      const toFull = await store.accountantRequests.create(request(accountant.user.id, full.email, at(2)));
      if (toFull.kind !== 'created') throw new Error('setup');
      expect(
        await store.accountantRequests.accept({ requestId: toFull.request.id, userId: full.user.id, email: full.email, organizationIds: [full.org.id], accountantEmail: accountant.email, at: at(3), maxPerProfile: 2, auditFor: () => [] }),
      ).toMatchObject({ kind: 'accepted', granted: [], skipped: [{ organizationId: full.org.id, reason: 'limit' }] });

      const toOther = await store.accountantRequests.create(request(accountant.user.id, other.email, at(2)));
      if (toOther.kind !== 'created') throw new Error('setup');
      expect(await store.accountantRequests.listPendingForTarget({ userId: other.user.id, email: other.email, at: at(17) })).toHaveLength(0);
      expect(
        await store.accountantRequests.accept({ requestId: toOther.request.id, userId: other.user.id, email: other.email, organizationIds: [other.org.id], accountantEmail: accountant.email, at: at(17), maxPerProfile: 3, auditFor: () => [] }),
      ).toBeNull();
    });

    it('lists newest first by keyset, cancels and resends only the accountant’s own pending requests (once a day)', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const someone = await person(store, 'Someone Else');
      const ids: string[] = [];
      for (let d = 0; d < 3; d++) {
        const r = await store.accountantRequests.create(request(accountant.user.id, `k${d}-${unique()}@x.ps`, at(2 + d)));
        if (r.kind === 'created') ids.push(r.request.id);
      }
      const page1 = await store.accountantRequests.listForAccountant({ accountantUserId: accountant.user.id, since: at(1), limit: 2 });
      expect(page1.map((r) => r.id)).toEqual([ids[2], ids[1]]);
      const page2 = await store.accountantRequests.listForAccountant({ accountantUserId: accountant.user.id, since: at(1), cursor: { createdAt: page1[1]!.createdAt, id: page1[1]!.id }, limit: 2 });
      expect(page2.map((r) => r.id)).toEqual([ids[0]]);

      expect(await store.accountantRequests.cancel({ accountantUserId: someone.user.id, id: ids[0]!, at: at(6), auditFor: () => [] })).toBeNull();
      expect(await store.accountantRequests.getForAccountant(someone.user.id, ids[0]!)).toBeNull();
      expect(await store.accountantRequests.resend({ accountantUserId: accountant.user.id, id: ids[2]!, at: at(4, 12), expiresAt: at(30), limits: ACCOUNTANT_REQUEST_LIMITS, auditFor: () => [] })).toMatchObject({ kind: 'limited' });
      expect(await store.accountantRequests.resend({ accountantUserId: accountant.user.id, id: ids[0]!, at: at(6), expiresAt: at(30), limits: ACCOUNTANT_REQUEST_LIMITS, auditFor: () => [] })).toMatchObject({ resentAt: at(6), expiresAt: at(30) });
      expect(await store.accountantRequests.cancel({ accountantUserId: accountant.user.id, id: ids[0]!, at: at(7), auditFor: () => [] })).toMatchObject({ status: 'CANCELLED' });
      expect(await store.accountantRequests.resend({ accountantUserId: accountant.user.id, id: ids[0]!, at: at(8), expiresAt: at(30), limits: ACCOUNTANT_REQUEST_LIMITS, auditFor: () => [] })).toBeNull();
    });

    it('lists owners’ live invites to the accountant’s address and declines one (the owner then reads it declined)', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const owner = await person(store);
      const invited = await store.accountantGrants.invite({ organizationId: owner.org.id, inviteEmail: accountant.email, locale: 'ar', invitedByUserId: owner.user.id, tokenDigest: `t-${unique()}`, expiresAt: at(20), at: at(2), max: 3, auditFor: () => [] });
      if (invited.kind !== 'created') throw new Error('setup');
      expect((await store.accountantGrants.listInvitesToEmail({ inviteEmail: accountant.email, at: at(3), since: at(1), limit: 10 })).map((g) => g.id)).toEqual([invited.grant.id]);
      expect(await store.accountantGrants.findInviteTo({ grantId: invited.grant.id, inviteEmail: 'other@x.ps', at: at(3) })).toBeNull();
      expect(await store.accountantGrants.findInviteTo({ grantId: invited.grant.id, inviteEmail: accountant.email, at: at(3) })).toMatchObject({ id: invited.grant.id });
      expect(await store.accountantGrants.declineInvite({ grantId: invited.grant.id, inviteEmail: accountant.email, at: at(4), auditFor: () => [] })).toMatchObject({ status: 'DECLINED', tokenDigest: null });
      expect(await store.accountantGrants.declineInvite({ grantId: invited.grant.id, inviteEmail: accountant.email, at: at(4), auditFor: () => [] })).toBeNull();
      expect((await store.accountantGrants.listInvitesToEmail({ inviteEmail: accountant.email, at: at(5), since: at(1), limit: 10 }))[0]).toMatchObject({ status: 'DECLINED' });
      expect((await store.accountantGrants.listLeft(owner.org.id, at(1))).map((g) => g.status)).toEqual(['DECLINED']);
    });

    it('anonymises the requests sent to a closing account', async () => {
      const store = await makeStore();
      const accountant = await person(store, 'Hadi Khatib');
      const client = await person(store);
      const created = await store.accountantRequests.create(request(accountant.user.id, client.email, at(2)));
      if (created.kind !== 'created') throw new Error('setup');
      expect(await store.accountantRequests.anonymiseForTarget({ userId: client.user.id, email: client.email })).toBe(1);
      expect(await store.accountantRequests.getForAccountant(accountant.user.id, created.request.id)).toMatchObject({ targetEmail: null, note: null });
    });
  });
}
