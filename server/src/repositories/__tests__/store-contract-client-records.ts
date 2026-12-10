import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { NumberingRanges } from '../../client-records/numbering.js';
import { IL_CLIENT_NUMBERING_DEFAULTS } from '../../jurisdictions/il/client-numbering.js';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-1407 storage contract (epic MUT-1400, ADR-474): an accountant's client records and numbering ranges. Create and
 * If-Match versions, a number unique per accountant (and free for another accountant), null numbers repeating,
 * the identity-seen stamp leaving the version, ranges replaced as a set, the person's and the profile's purge, and the
 * race for one number. Run against the memory store and Postgres.
 */
export function describeLedgerStoreClientRecordContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 8, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const userInput = (): CreateUserInput => ({
    email: `rec-${unique()}@books.ps`,
    displayName: 'Hadi Accountant',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });

  async function setup(store: LedgerStore, profiles = 3) {
    const { user } = await store.users.create(userInput());
    const { user: other } = await store.users.create(userInput());
    const ids: string[] = [];
    for (let i = 0; i < profiles; i++) {
      const created = await store.organizations.createOwned(other.id, { name: `Client ${i}`, slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 20, { actorId: other.id, requestId: null });
      if (created.kind !== 'created') throw new Error('cap');
      ids.push(created.organization.id);
    }
    return { user, other, ids };
  }

  describe(`${name} LedgerStore client record contract (MUT-1407)`, () => {
    it('creates, versions by If-Match, keeps what a write leaves out, and clears with null', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const created = await store.clientRecords.put(user.id, ids[0]!, { clientNumber: 204, notes: 'calls on Sundays' }, null, T0);
      expect(created).toMatchObject({ kind: 'created', record: { clientNumber: 204, notes: 'calls on Sundays', version: 1, identitySeenAt: null } });
      expect(await store.clientRecords.put(user.id, ids[0]!, { notes: 'x' }, null, T0)).toMatchObject({ kind: 'stale', record: { version: 1 } });
      expect(await store.clientRecords.put(user.id, ids[0]!, { notes: 'x' }, 7, T0)).toMatchObject({ kind: 'stale' });
      expect(await store.clientRecords.put(user.id, ids[1]!, { notes: 'x' }, 1, T0)).toEqual({ kind: 'not_found' });
      const updated = await store.clientRecords.put(user.id, ids[0]!, { notes: 'new' }, 1, plus(1000));
      expect(updated).toMatchObject({ kind: 'updated', record: { clientNumber: 204, notes: 'new', version: 2, updatedAt: plus(1000) } });
      const cleared = await store.clientRecords.put(user.id, ids[0]!, { clientNumber: null, notes: null }, 2, plus(2000));
      expect(cleared).toMatchObject({ kind: 'updated', record: { clientNumber: null, notes: null, version: 3 } });
      expect(await store.clientRecords.get(user.id, ids[0]!)).toMatchObject({ version: 3, clientNumber: null });
      expect(await store.clientRecords.get(user.id, ids[2]!)).toBeNull();
    });

    it('a number is unique per accountant: a second client refused with its holder, another accountant free, none repeats', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const { user: colleague } = await store.users.create(userInput());
      await store.clientRecords.put(user.id, ids[0]!, { clientNumber: 100 }, null, T0);
      expect(await store.clientRecords.put(user.id, ids[1]!, { clientNumber: 100 }, null, T0)).toEqual({ kind: 'taken', heldBy: ids[0] });
      expect(await store.clientRecords.get(user.id, ids[1]!)).toBeNull();
      expect(await store.clientRecords.put(colleague.id, ids[1]!, { clientNumber: 100 }, null, T0)).toMatchObject({ kind: 'created' });
      // The same client keeps its own number; two records with no number are fine.
      expect(await store.clientRecords.put(user.id, ids[0]!, { clientNumber: 100, notes: 'same' }, 1, T0)).toMatchObject({ kind: 'updated' });
      await store.clientRecords.put(user.id, ids[1]!, { notes: 'a' }, null, T0);
      await store.clientRecords.put(user.id, ids[2]!, { notes: 'b' }, null, T0);
      expect((await store.clientRecords.listFor(user.id)).map((r) => r.clientNumber).sort()).toEqual([100, null, null]);
    });

    it('two concurrent writes of one number: one wins, the other is taken', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const results = await Promise.all([store.clientRecords.put(user.id, ids[0]!, { clientNumber: 205 }, null, T0), store.clientRecords.put(user.id, ids[1]!, { clientNumber: 205 }, null, T0)]);
      expect(results.map((r) => r.kind).sort()).toEqual(['created', 'taken']);
      const records = await store.clientRecords.listFor(user.id);
      expect(records.filter((r) => r.clientNumber === 205)).toHaveLength(1);
    });

    it('marks the identity seen without changing the version, creating the row when absent', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const first = await store.clientRecords.markIdentitySeen(user.id, ids[0]!, T0);
      expect(first).toMatchObject({ identitySeenAt: T0, clientNumber: null, version: 1 });
      await store.clientRecords.put(user.id, ids[0]!, { clientNumber: 301 }, 1, plus(1000));
      const again = await store.clientRecords.markIdentitySeen(user.id, ids[0]!, plus(5000));
      expect(again).toMatchObject({ identitySeenAt: plus(5000), clientNumber: 301, version: 2 });
    });

    it('ranges: none until saved, replaced as a full set, per accountant', async () => {
      const store = await makeStore();
      const { user } = await setup(store, 0);
      const { user: colleague } = await store.users.create(userInput());
      expect((await store.clientRecords.rangesOf(user.id)).size).toBe(0);
      const mine: NumberingRanges = { ...IL_CLIENT_NUMBERING_DEFAULTS, COMPANY: { start: 1000, end: 1999 } };
      await store.clientRecords.setRanges(user.id, mine, T0);
      const got = await store.clientRecords.rangesOf(user.id);
      expect(got.size).toBe(6);
      expect(got.get('COMPANY')).toEqual({ start: 1000, end: 1999 });
      await store.clientRecords.setRanges(user.id, { ...mine, COMPANY: { start: 100, end: 199 } }, plus(1000));
      expect((await store.clientRecords.rangesOf(user.id)).get('COMPANY')).toEqual({ start: 100, end: 199 });
      expect((await store.clientRecords.rangesOf(colleague.id)).size).toBe(0);
    });

    it('the accountant’s closure purge takes their records and ranges; a deleted profile takes every accountant’s record of it', async () => {
      const store = await makeStore();
      const { user, other, ids } = await setup(store, 2);
      await store.clientRecords.put(user.id, ids[0]!, { clientNumber: 111, notes: 'secret' }, null, T0);
      await store.clientRecords.put(user.id, ids[1]!, { clientNumber: 112 }, null, T0);
      await store.clientRecords.setRanges(user.id, IL_CLIENT_NUMBERING_DEFAULTS, T0);
      const close = async (userId: string, at: Date) => {
        const session = await store.sessions.create({ userId, tokenDigest: `${unique()}${unique()}`.padEnd(64, '0'), kind: 'cookie', at, idleExpiresAt: plus(86_400_000), absoluteExpiresAt: plus(86_400_000), userAgent: null });
        await store.users.requestClosure({ userId, at, deleteAfter: closureDeadline(at), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
        const due = new Date(at.getTime() + GRACE_MS + 1000);
        await store.accountPurge.claim(userId, due);
        await store.accountPurge.purge(userId, due);
      };
      // The profiles' owner closes their account: the profiles go, and the accountant's records of them with them.
      await close(other.id, T0);
      expect(await store.clientRecords.listFor(user.id)).toEqual([]);
      expect((await store.clientRecords.rangesOf(user.id)).size).toBe(6);
      await close(user.id, T0);
      expect((await store.clientRecords.rangesOf(user.id)).size).toBe(0);
    });
  });
}
