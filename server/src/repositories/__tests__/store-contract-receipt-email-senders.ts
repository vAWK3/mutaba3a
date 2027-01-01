import { describe, expect, it } from 'vitest';
import type { CreateUserInput, LedgerStore, NewReceiptEmailSender } from '../ports.js';

/**
 * MUT-1072 storage contract (epic MUT-1067): receipts-by-email senders. A key is VERIFIED on one account at most, a
 * PENDING row never holds it, an account lists a key once among its live rows, the live-sender limit, single-use
 * verification with expiry, re-pointing and pausing, and the purge. Run against the memory store and Postgres.
 */
export function describeLedgerStoreReceiptEmailSendersContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 3, 9, 0, 0));
  const HOUR = 3_600_000;
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const digest = () => `${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const userInput = (): CreateUserInput => ({
    email: `owner-${unique()}@studio.ps`,
    displayName: 'Rana Saleh',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  const person = async (store: LedgerStore) => {
    const user = (await store.users.create(userInput())).user;
    const organizationId = (await store.memberships.listByUser(user.id))[0]!.organizationId;
    return { user, organizationId };
  };
  const pending = (userId: string, organizationId: string, emailKey: string, over: Partial<NewReceiptEmailSender> = {}): NewReceiptEmailSender => ({
    userId,
    organizationId,
    email: emailKey,
    emailKey,
    locale: 'ar',
    verified: false,
    tokenDigest: digest(),
    tokenExpiresAt: plus(72 * HOUR),
    isAccountEmail: false,
    at: T0,
    max: 10,
    ...over,
  });
  const key = () => `${unique()}@gmail.com`;

  describe(`${name} LedgerStore receipt email senders contract (MUT-1072)`, () => {
    it('adds a PENDING sender, reads it back, and verifies it once with its token', async () => {
      const store = await makeStore();
      const a = await person(store);
      const input = pending(a.user.id, a.organizationId, key());
      const added = await store.receiptEmailSenders.add(input);
      expect(added).toMatchObject({ kind: 'created', sender: { status: 'PENDING', verifiedAt: null, userId: a.user.id, organizationId: a.organizationId } });
      if (added.kind !== 'created') throw new Error('not created');
      expect(await store.receiptEmailSenders.getById(added.sender.id)).toEqual(added.sender);
      expect(await store.receiptEmailSenders.findByTokenDigest(input.tokenDigest!)).toEqual(added.sender);
      expect(await store.receiptEmailSenders.findVerifiedByKey(input.emailKey)).toBeNull();

      const verified = await store.receiptEmailSenders.verify({ tokenDigest: input.tokenDigest!, at: plus(HOUR) });
      expect(verified).toMatchObject({ kind: 'verified', sender: { status: 'VERIFIED', verifiedAt: plus(HOUR) } });
      expect(await store.receiptEmailSenders.findVerifiedByKey(input.emailKey)).toMatchObject({ id: added.sender.id });
      // Single use: the same link again changes nothing.
      expect(await store.receiptEmailSenders.verify({ tokenDigest: input.tokenDigest!, at: plus(2 * HOUR) })).toMatchObject({ kind: 'already', sender: { verifiedAt: plus(HOUR) } });
      expect(await store.receiptEmailSenders.verify({ tokenDigest: digest(), at: plus(HOUR) })).toEqual({ kind: 'not_found' });
    });

    it('an expired link does not verify; a reissue gives a fresh one and the old stops working', async () => {
      const store = await makeStore();
      const a = await person(store);
      const input = pending(a.user.id, a.organizationId, key());
      const added = await store.receiptEmailSenders.add(input);
      if (added.kind !== 'created') throw new Error('not created');
      expect(await store.receiptEmailSenders.verify({ tokenDigest: input.tokenDigest!, at: plus(72 * HOUR) })).toMatchObject({ kind: 'expired' });
      const fresh = digest();
      expect(await store.receiptEmailSenders.reissue({ id: added.sender.id, tokenDigest: fresh, tokenExpiresAt: plus(150 * HOUR), at: plus(73 * HOUR) })).toMatchObject({ tokenDigest: fresh });
      expect(await store.receiptEmailSenders.verify({ tokenDigest: input.tokenDigest!, at: plus(74 * HOUR) })).toEqual({ kind: 'not_found' });
      expect(await store.receiptEmailSenders.verify({ tokenDigest: fresh, at: plus(74 * HOUR) })).toMatchObject({ kind: 'verified' });
      // A verified sender takes no new token.
      expect(await store.receiptEmailSenders.reissue({ id: added.sender.id, tokenDigest: digest(), tokenExpiresAt: plus(200 * HOUR), at: plus(75 * HOUR) })).toBeNull();
    });

    it('one address belongs to one account: VERIFIED elsewhere is taken; PENDING elsewhere holds nothing', async () => {
      const store = await makeStore();
      const [a, b, c] = [await person(store), await person(store), await person(store)];
      const k = key();
      const forA = pending(a.user.id, a.organizationId, k);
      const forB = pending(b.user.id, b.organizationId, k);
      expect((await store.receiptEmailSenders.add(forA)).kind).toBe('created');
      // Someone else adding the same address while A's is unconfirmed: allowed (no squatting).
      expect((await store.receiptEmailSenders.add(forB)).kind).toBe('created');
      expect((await store.receiptEmailSenders.verify({ tokenDigest: forB.tokenDigest!, at: plus(HOUR) })).kind).toBe('verified');
      // Now it is B's: A's link answers in_use, and a third account can't add it.
      expect(await store.receiptEmailSenders.verify({ tokenDigest: forA.tokenDigest!, at: plus(HOUR) })).toMatchObject({ kind: 'taken' });
      expect(await store.receiptEmailSenders.add(pending(c.user.id, c.organizationId, k))).toEqual({ kind: 'taken' });
    });

    it('an account lists a key once among its live senders; the add answers the existing one', async () => {
      const store = await makeStore();
      const a = await person(store);
      const k = key();
      const first = await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, k));
      if (first.kind !== 'created') throw new Error('not created');
      expect(await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, k))).toEqual({ kind: 'exists', sender: first.sender });
    });

    it('refuses past the live-sender limit; a paused sender does not count', async () => {
      const store = await makeStore();
      const a = await person(store);
      const first = await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }));
      expect((await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }))).kind).toBe('created');
      expect(await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }))).toEqual({ kind: 'limit', count: 2 });
      if (first.kind !== 'created') throw new Error('not created');
      await store.receiptEmailSenders.disable({ id: first.sender.id, reason: 'NO_ACCESS', at: plus(HOUR) });
      expect((await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }))).kind).toBe('created');
    });

    it('a two-add race at the limit: exactly one is created', async () => {
      const store = await makeStore();
      const a = await person(store);
      await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }));
      const results = await Promise.all([store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 })), store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, key(), { max: 2 }))]);
      expect(results.map((r) => r.kind).sort()).toEqual(['created', 'limit']);
    });

    it('pause, restore and re-point: a paused verified sender comes back VERIFIED; taken if another account verified it meanwhile', async () => {
      const store = await makeStore();
      const [a, b] = [await person(store), await person(store)];
      const k = key();
      const added = await store.receiptEmailSenders.add(pending(a.user.id, a.organizationId, k, { verified: true, tokenDigest: null, tokenExpiresAt: null, isAccountEmail: true }));
      if (added.kind !== 'created') throw new Error('not created');
      expect(added.sender).toMatchObject({ status: 'VERIFIED', isAccountEmail: true, verifiedAt: T0 });
      expect(await store.receiptEmailSenders.disable({ id: added.sender.id, reason: 'NO_ACCESS', at: plus(HOUR) })).toMatchObject({ status: 'DISABLED', disabledReason: 'NO_ACCESS' });
      expect(await store.receiptEmailSenders.disable({ id: added.sender.id, reason: 'NO_ACCESS', at: plus(HOUR) })).toBeNull();
      expect(await store.receiptEmailSenders.findVerifiedByKey(k)).toBeNull();
      expect(await store.receiptEmailSenders.restore({ id: added.sender.id, at: plus(2 * HOUR) })).toMatchObject({ status: 'VERIFIED', disabledReason: null });

      // MUT-2781: REMOVED replaces a pause for access and is never restored.
      await store.receiptEmailSenders.disable({ id: added.sender.id, reason: 'NO_ACCESS', at: plus(2 * HOUR) });
      await store.receiptEmailSenders.pauseRemoved({ organizationId: added.sender.organizationId, userId: added.sender.userId, at: plus(2 * HOUR) });
      expect(await store.receiptEmailSenders.restore({ id: added.sender.id, at: plus(2 * HOUR) })).toBeNull();
      expect(await store.receiptEmailSenders.setProfile({ id: added.sender.id, organizationId: added.sender.organizationId, at: plus(2 * HOUR) })).toMatchObject({ status: 'VERIFIED', disabledReason: null });

      await store.receiptEmailSenders.disable({ id: added.sender.id, reason: 'READ_ONLY', at: plus(3 * HOUR) });
      const forB = pending(b.user.id, b.organizationId, k);
      await store.receiptEmailSenders.add(forB);
      await store.receiptEmailSenders.verify({ tokenDigest: forB.tokenDigest!, at: plus(3 * HOUR) });
      expect(await store.receiptEmailSenders.restore({ id: added.sender.id, at: plus(4 * HOUR) })).toBe('taken');
      expect(await store.receiptEmailSenders.setProfile({ id: added.sender.id, organizationId: a.organizationId, at: plus(4 * HOUR) })).toBe('taken');
    });

    it('lists an account’s own senders and others’ live senders on given profiles', async () => {
      const store = await makeStore();
      const [owner, accountant] = [await person(store), await person(store)];
      const mine = await store.receiptEmailSenders.add(pending(owner.user.id, owner.organizationId, key()));
      const theirs = await store.receiptEmailSenders.add(pending(accountant.user.id, owner.organizationId, key()));
      if (mine.kind !== 'created' || theirs.kind !== 'created') throw new Error('not created');
      expect((await store.receiptEmailSenders.listForUser(owner.user.id)).map((s) => s.id)).toEqual([mine.sender.id]);
      expect((await store.receiptEmailSenders.listOthersForOrganizations(owner.user.id, [owner.organizationId])).map((s) => s.id)).toEqual([theirs.sender.id]);
      expect(await store.receiptEmailSenders.listOthersForOrganizations(owner.user.id, [])).toEqual([]);
      expect(await store.receiptEmailSenders.remove(theirs.sender.id)).toBe(true);
      expect(await store.receiptEmailSenders.remove(theirs.sender.id)).toBe(false);
      expect(await store.receiptEmailSenders.listOthersForOrganizations(owner.user.id, [owner.organizationId])).toEqual([]);
    });

    it('MUT-1141: the account switch is on by default, off and on follow the person, a repeat changes nothing', async () => {
      const store = await makeStore();
      const a = await person(store);
      const b = await person(store);
      expect(await store.receiptEmailSenders.enabledOf(a.user.id)).toBe(true);
      expect(await store.receiptEmailSenders.setEnabled(a.user.id, false, plus(HOUR))).toBe(false);
      expect(await store.receiptEmailSenders.setEnabled(a.user.id, false, plus(2 * HOUR))).toBe(false);
      expect(await store.receiptEmailSenders.enabledOf(a.user.id)).toBe(false);
      expect(await store.receiptEmailSenders.enabledOf(b.user.id)).toBe(true);
      expect(await store.receiptEmailSenders.setEnabled(a.user.id, true, plus(3 * HOUR))).toBe(true);
      expect(await store.receiptEmailSenders.enabledOf(a.user.id)).toBe(true);
    });

    it('MUT-1142: the first emailed approval is recorded once per person, and the second racer loses', async () => {
      const store = await makeStore();
      const a = await person(store);
      const b = await person(store);
      const results = await Promise.all([store.receiptEmailSenders.markFirstEmailApproved(a.user.id, T0), store.receiptEmailSenders.markFirstEmailApproved(a.user.id, plus(HOUR))]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.receiptEmailSenders.markFirstEmailApproved(a.user.id, plus(2 * HOUR))).toBe(false);
      expect(await store.receiptEmailSenders.markFirstEmailApproved(b.user.id, plus(2 * HOUR))).toBe(true);
    });
  });
}
