import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { NumberingRanges } from '../../client-records/numbering.js';
import { IL_CLIENT_NUMBERING_DEFAULTS } from '../../jurisdictions/il/client-numbering.js';
import { deskKey, type DeskKey } from '../../client-records/records.js';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/** The accountant's own key (no office): what every MUT-1407 case runs on. */
const by = (userId: string): DeskKey => deskKey(userId, null, false);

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
      const created = await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 204, notes: 'calls on Sundays' }, null, T0);
      expect(created).toMatchObject({ kind: 'created', record: { clientNumber: 204, notes: 'calls on Sundays', version: 1, identitySeenAt: null } });
      expect(await store.clientRecords.put(by(user.id), ids[0]!, { notes: 'x' }, null, T0)).toMatchObject({ kind: 'stale', record: { version: 1 } });
      expect(await store.clientRecords.put(by(user.id), ids[0]!, { notes: 'x' }, 7, T0)).toMatchObject({ kind: 'stale' });
      expect(await store.clientRecords.put(by(user.id), ids[1]!, { notes: 'x' }, 1, T0)).toEqual({ kind: 'not_found' });
      const updated = await store.clientRecords.put(by(user.id), ids[0]!, { notes: 'new' }, 1, plus(1000));
      expect(updated).toMatchObject({ kind: 'updated', record: { clientNumber: 204, notes: 'new', version: 2, updatedAt: plus(1000) } });
      const cleared = await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: null, notes: null }, 2, plus(2000));
      expect(cleared).toMatchObject({ kind: 'updated', record: { clientNumber: null, notes: null, version: 3 } });
      expect(await store.clientRecords.get(by(user.id), ids[0]!)).toMatchObject({ version: 3, clientNumber: null });
      expect(await store.clientRecords.get(by(user.id), ids[2]!)).toBeNull();
    });

    it('a number is unique per accountant: a second client refused with its holder, another accountant free, none repeats', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const { user: colleague } = await store.users.create(userInput());
      await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 100 }, null, T0);
      expect(await store.clientRecords.put(by(user.id), ids[1]!, { clientNumber: 100 }, null, T0)).toEqual({ kind: 'taken', heldBy: ids[0] });
      expect(await store.clientRecords.get(by(user.id), ids[1]!)).toBeNull();
      expect(await store.clientRecords.put(by(colleague.id), ids[1]!, { clientNumber: 100 }, null, T0)).toMatchObject({ kind: 'created' });
      // The same client keeps its own number; two records with no number are fine.
      expect(await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 100, notes: 'same' }, 1, T0)).toMatchObject({ kind: 'updated' });
      await store.clientRecords.put(by(user.id), ids[1]!, { notes: 'a' }, null, T0);
      await store.clientRecords.put(by(user.id), ids[2]!, { notes: 'b' }, null, T0);
      expect((await store.clientRecords.listFor(by(user.id))).map((r) => r.clientNumber).sort()).toEqual([100, null, null]);
    });

    it('two concurrent writes of one number: one wins, the other is taken', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const results = await Promise.all([store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 205 }, null, T0), store.clientRecords.put(by(user.id), ids[1]!, { clientNumber: 205 }, null, T0)]);
      expect(results.map((r) => r.kind).sort()).toEqual(['created', 'taken']);
      const records = await store.clientRecords.listFor(by(user.id));
      expect(records.filter((r) => r.clientNumber === 205)).toHaveLength(1);
    });

    it('marks the identity seen without changing the version, creating the row when absent', async () => {
      const store = await makeStore();
      const { user, ids } = await setup(store);
      const first = await store.clientRecords.markIdentitySeen(by(user.id), ids[0]!, T0);
      expect(first).toMatchObject({ identitySeenAt: T0, clientNumber: null, version: 1 });
      await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 301 }, 1, plus(1000));
      const again = await store.clientRecords.markIdentitySeen(by(user.id), ids[0]!, plus(5000));
      expect(again).toMatchObject({ identitySeenAt: plus(5000), clientNumber: 301, version: 2 });
    });

    it('ranges: none until saved, replaced as a full set, per accountant', async () => {
      const store = await makeStore();
      const { user } = await setup(store, 0);
      const { user: colleague } = await store.users.create(userInput());
      expect((await store.clientRecords.rangesOf(by(user.id))).size).toBe(0);
      const mine: NumberingRanges = { ...IL_CLIENT_NUMBERING_DEFAULTS, COMPANY: { start: 1000, end: 1999 } };
      await store.clientRecords.setRanges(by(user.id), mine, T0);
      const got = await store.clientRecords.rangesOf(by(user.id));
      expect(got.size).toBe(6);
      expect(got.get('COMPANY')).toEqual({ start: 1000, end: 1999 });
      await store.clientRecords.setRanges(by(user.id), { ...mine, COMPANY: { start: 100, end: 199 } }, plus(1000));
      expect((await store.clientRecords.rangesOf(by(user.id))).get('COMPANY')).toEqual({ start: 100, end: 199 });
      expect((await store.clientRecords.rangesOf(by(colleague.id))).size).toBe(0);
    });

    it('the accountant’s closure purge takes their records and ranges; a deleted profile takes every accountant’s record of it', async () => {
      const store = await makeStore();
      const { user, other, ids } = await setup(store, 2);
      await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 111, notes: 'secret' }, null, T0);
      await store.clientRecords.put(by(user.id), ids[1]!, { clientNumber: 112 }, null, T0);
      await store.clientRecords.setRanges(by(user.id), IL_CLIENT_NUMBERING_DEFAULTS, T0);
      const close = async (userId: string, at: Date) => {
        const session = await store.sessions.create({ userId, tokenDigest: `${unique()}${unique()}`.padEnd(64, '0'), kind: 'cookie', at, idleExpiresAt: plus(86_400_000), absoluteExpiresAt: plus(86_400_000), userAgent: null });
        await store.users.requestClosure({ userId, at, deleteAfter: closureDeadline(at), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
        const due = new Date(at.getTime() + GRACE_MS + 1000);
        await store.accountPurge.claim(userId, due);
        await store.accountPurge.purge(userId, due);
      };
      // The profiles' owner closes their account: the profiles go, and the accountant's records of them with them.
      await close(other.id, T0);
      expect(await store.clientRecords.listFor(by(user.id))).toEqual([]);
      expect((await store.clientRecords.rangesOf(by(user.id))).size).toBe(6);
      await close(user.id, T0);
      expect((await store.clientRecords.rangesOf(by(user.id))).size).toBe(0);
    });

    describe('MUT-1549 (ADR-512 d4): managers and all clients', () => {
      async function officeOf(store: LedgerStore, userId: string) {
        const created = await store.organizations.createOwned(userId, { name: 'Dar Accounting', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 20, { actorId: userId, requestId: null });
        if (created.kind !== 'created') throw new Error('cap');
        return created.organization.id;
      }

      it('setManager creates or updates the office record without a version change; managedBy and reassign follow it', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store);
        const { user: staff } = await store.users.create(userInput());
        const { user: other } = await store.users.create(userInput());
        const officeId = await officeOf(store, user.id);
        const key = deskKey(user.id, officeId, true);
        await store.clientRecords.put(key, ids[0]!, { clientNumber: 5 }, null, T0);
        expect(await store.clientRecords.setManager(key, ids[0]!, staff.id, plus(1))).toMatchObject({ managerUserId: staff.id, clientNumber: 5, version: 1 });
        expect(await store.clientRecords.setManager(key, ids[1]!, staff.id, plus(2))).toMatchObject({ managerUserId: staff.id, officeOrganizationId: officeId });
        expect((await store.clientRecords.managedBy(officeId, staff.id)).sort()).toEqual([ids[0], ids[1]].sort());
        expect(await store.clientRecords.reassignManager(officeId, staff.id, other.id, plus(3))).toBe(2);
        expect(await store.clientRecords.managedBy(officeId, staff.id)).toEqual([]);
        expect(await store.clientRecords.reassignManager(officeId, other.id, null, plus(4))).toBe(2);
        expect((await store.clientRecords.get(key, ids[0]!))?.managerUserId).toBeNull();
      });

      it('allClients is off until set; a member who leaves the office loses their clients and their scope', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store, 1);
        const { user: staff } = await store.users.create(userInput());
        const officeId = await officeOf(store, user.id);
        expect(await store.clientRecords.allClientsOf(officeId, staff.id)).toBe(false);
        await store.memberships.grant(staff.id, officeId, T0);
        await store.clientRecords.setAllClients(officeId, staff.id, true, T0);
        expect(await store.clientRecords.allClientsOf(officeId, staff.id)).toBe(true);
        await store.clientRecords.setManager(deskKey(user.id, officeId, true), ids[0]!, staff.id, T0);
        expect(await store.memberships.revoke(staff.id, officeId)).toBe(true);
        expect(await store.clientRecords.allClientsOf(officeId, staff.id)).toBe(false);
        expect(await store.clientRecords.managedBy(officeId, staff.id)).toEqual([]);
      });

      it('MUT-2574: payroll is off until set, beside allClients, per office; it goes with the membership', async () => {
        const store = await makeStore();
        const { user } = await setup(store, 1);
        const { user: staff } = await store.users.create(userInput());
        const officeId = await officeOf(store, user.id);
        const other = await officeOf(store, user.id);
        await store.memberships.grant(staff.id, officeId, T0);
        const read = async () => [await store.clientRecords.allClientsOf(officeId, staff.id), await store.clientRecords.payrollAllowed(officeId, staff.id)];
        expect(await read()).toEqual([false, false]);
        await store.clientRecords.setAllClients(officeId, staff.id, true, T0);
        expect(await read()).toEqual([true, false]);
        await store.clientRecords.setPayrollAllowed(officeId, staff.id, true, T0);
        await store.clientRecords.setAllClients(officeId, staff.id, false, T0);
        expect(await read()).toEqual([false, true]);
        expect(await store.clientRecords.payrollAllowedIn(officeId)).toEqual([staff.id]);
        expect(await store.clientRecords.payrollAllowedIn(other)).toEqual([]);
        expect(await store.clientRecords.payrollAllowed(other, staff.id)).toBe(false);
        await store.memberships.revoke(staff.id, officeId);
        expect(await read()).toEqual([false, false]);
      });
    });

    describe('MUT-1547 (ADR-512): the office key', () => {
      async function office(store: LedgerStore, userId: string) {
        const created = await store.organizations.createOwned(userId, { name: 'Dar Accounting', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 20, { actorId: userId, requestId: null });
        if (created.kind !== 'created') throw new Error('cap');
        return created.organization.id;
      }

      it('adopting an office gives it to the accountant’s records and ranges; both keys then read the same rows', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store);
        await store.clientRecords.put(by(user.id), ids[0]!, { clientNumber: 101, notes: 'kept' }, null, T0);
        await store.clientRecords.setRanges(by(user.id), IL_CLIENT_NUMBERING_DEFAULTS, T0);
        const officeId = await office(store, user.id);
        expect(await store.accountantGrants.officeOf(user.id)).toBeNull();
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: officeId, at: T0 })).toBe(true);
        expect(await store.accountantGrants.officeOf(user.id)).toBe(officeId);
        const byOffice = deskKey(user.id, officeId, true);
        expect(await store.clientRecords.get(byOffice, ids[0]!)).toMatchObject({ clientNumber: 101, notes: 'kept', officeOrganizationId: officeId, version: 1 });
        expect((await store.clientRecords.rangesOf(byOffice)).size).toBe(6);
        expect(await store.clientRecords.listFor(by(user.id))).toHaveLength(1);
      });

      it('adoptOffice refuses a profile that is not the accountant’s own Business profile, and a second office', async () => {
        const store = await makeStore();
        const { user, other, ids } = await setup(store, 1);
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: ids[0]!, at: T0 })).toBe(false);
        const first = await office(store, user.id);
        const second = await office(store, user.id);
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: first, at: T0 })).toBe(true);
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: first, at: plus(1000) })).toBe(true);
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: second, at: T0 })).toBe(false);
        expect(await store.accountantGrants.adoptOffice({ accountantUserId: other.id, organizationId: first, at: T0 })).toBe(false);
        expect(await store.accountantGrants.officeOf(user.id)).toBe(first);
      });

      it('writes by either key keep both: an office write is found by the accountant, an accountant write by the office', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store);
        const officeId = await office(store, user.id);
        const byOffice = deskKey(user.id, officeId, true);
        const byPerson = deskKey(user.id, officeId, false);
        expect(await store.clientRecords.put(byOffice, ids[0]!, { clientNumber: 7 }, null, T0)).toMatchObject({ kind: 'created', record: { accountantUserId: user.id, officeOrganizationId: officeId } });
        expect(await store.clientRecords.get(byPerson, ids[0]!)).toMatchObject({ clientNumber: 7 });
        await store.clientRecords.put(byPerson, ids[1]!, { notes: 'flag off' }, null, T0);
        expect(await store.clientRecords.get(byOffice, ids[1]!)).toMatchObject({ notes: 'flag off', officeOrganizationId: officeId });
        await store.clientRecords.markIdentitySeen(byOffice, ids[2]!, plus(1000));
        expect(await store.clientRecords.get(byPerson, ids[2]!)).toMatchObject({ identitySeenAt: plus(1000), officeOrganizationId: officeId });
        await store.clientRecords.setRanges(byOffice, { ...IL_CLIENT_NUMBERING_DEFAULTS, COMPANY: { start: 900, end: 999 } }, T0);
        expect((await store.clientRecords.rangesOf(byPerson)).get('COMPANY')).toEqual({ start: 900, end: 999 });
        expect((await store.clientRecords.listFor(byOffice)).map((r) => r.organizationId).sort()).toEqual([...ids].sort());
      });

      it('a number is unique per office: a colleague in the same office is refused with its holder', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store);
        const { user: colleague } = await store.users.create(userInput());
        const officeId = await office(store, user.id);
        await store.clientRecords.put(deskKey(user.id, officeId, true), ids[0]!, { clientNumber: 100 }, null, T0);
        expect(await store.clientRecords.put(deskKey(colleague.id, officeId, true), ids[1]!, { clientNumber: 100 }, null, T0)).toEqual({ kind: 'taken', heldBy: ids[0] });
        // The colleague's office record is the office's: the same row, whoever reads it.
        expect(await store.clientRecords.get(deskKey(colleague.id, officeId, true), ids[0]!)).toMatchObject({ clientNumber: 100, accountantUserId: user.id });
      });

      it('MUT-1726: a customer link is unique per office, keeps its first stamp through an unlink, and is read back by customer', async () => {
        const store = await makeStore();
        const { user, ids } = await setup(store);
        const officeId = await office(store, user.id);
        const key = deskKey(user.id, officeId, true);
        const customer = await store.customers.create({ organizationId: officeId, name: 'Haddad Ltd', email: null, phone: null, notes: null, kind: 'BUSINESS', contactName: null }, T0);
        const set = await store.clientRecords.setCustomerLink(key, ids[0]!, customer.id, T0);
        expect(set).toMatchObject({ kind: 'set', record: { customerId: customer.id, customerLinkedAt: T0, version: 1 } });
        expect(await store.clientRecords.setCustomerLink(key, ids[1]!, customer.id, T0)).toEqual({ kind: 'taken', heldBy: ids[0] });
        expect(await store.clientRecords.clientsOfCustomers(officeId, [customer.id])).toEqual(new Map([[customer.id, ids[0]]]));
        const unlinked = await store.clientRecords.setCustomerLink(key, ids[0]!, null, plus(1000));
        expect(unlinked).toMatchObject({ kind: 'set', record: { customerId: null, customerLinkedAt: T0 } });
        expect(await store.clientRecords.clientsOfCustomers(officeId, [customer.id])).toEqual(new Map());
        expect((await store.clientRecords.setCustomerLink(key, ids[1]!, customer.id, plus(2000))).kind).toBe('set');
        expect(await store.customers.findByName(officeId, 'Haddad Ltd')).toMatchObject({ id: customer.id });
        expect(await store.customers.findByName(officeId, 'haddad ltd')).toBeNull();
      });
    });
  });
}
