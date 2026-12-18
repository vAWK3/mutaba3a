import { describe, expect, it } from 'vitest';
import type { LedgerStore, PayMethodInput } from '../ports.js';

/**
 * MUT-2274 (epic MUT-2005) contract, in memory and on Postgres: a profile's ways to pay as one versioned, ordered set
 * (kept kinds keep their ids, dropped ones are archived, the bank consent moves only with its account), a customer's
 * own choice, and a statement link's snapshot. The Postgres store is shared with other suites, so each check reads only
 * what it wrote.
 */
export function describePayMethodsStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));
  const way = (kind: PayMethodInput['kind'], over: Partial<PayMethodInput> = {}): PayMethodInput => ({ kind, onByDefault: true, paymentAccountId: null, url: null, chequePayee: null, officeHours: null, ...over });

  async function person(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@pay.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { user, org: personalOrganization };
  }

  describe(`${name} ways-to-pay store (MUT-2274)`, () => {
    it('payMethods: one versioned, ordered set; kept kinds keep their ids, dropped ones archive; the bank consent moves with its account', async () => {
      const store = await makeStore();
      const owner = await person(store);
      const other = await person(store);
      const org = owner.org.id;
      expect(await store.payMethods.get(org)).toEqual({ version: 1, methods: [] });
      const first = await store.payMethods.replace({ organizationId: org, methods: [way('BANK_TRANSFER', { paymentAccountId: '00000000-0000-4000-8000-0000000000a1' }), way('PAY_LINK', { url: 'https://pay.example.test/r' }), way('CASH', { onByDefault: false })], expectedVersion: 1, userId: owner.user.id, at: at(1) });
      expect(first.kind).toBe('updated');
      if (first.kind !== 'updated') return;
      expect(first.record.version).toBe(2);
      expect(first.record.methods.map((m) => [m.kind, m.position, m.onByDefault])).toEqual([['BANK_TRANSFER', 0, true], ['PAY_LINK', 1, true], ['CASH', 2, false]]);
      const bank = first.record.methods[0]!;
      expect(bank).toMatchObject({ bankSharedConfirmedAt: at(1), bankSharedConfirmedByUserId: owner.user.id, archivedAt: null });
      expect(first.record.methods[2]!.bankSharedConfirmedAt).toBeNull();
      // A stale version changes nothing; another profile sees nothing.
      expect((await store.payMethods.replace({ organizationId: org, methods: [], expectedVersion: 1, userId: owner.user.id, at: at(2) })).kind).toBe('stale');
      expect(await store.payMethods.get(other.org.id)).toEqual({ version: 1, methods: [] });
      // Reordered, PAY_LINK dropped, PHONE added: ids kept for kept kinds, the bank consent unchanged (same account).
      const second = await store.payMethods.replace({ organizationId: org, methods: [way('CASH'), way('BANK_TRANSFER', { paymentAccountId: '00000000-0000-4000-8000-0000000000a1' }), way('PHONE')], expectedVersion: 2, userId: other.user.id, at: at(3) });
      if (second.kind !== 'updated') throw new Error(second.kind);
      expect(second.record.version).toBe(3);
      expect(second.record.methods.map((m) => m.kind)).toEqual(['CASH', 'BANK_TRANSFER', 'PHONE']);
      expect(second.record.methods[0]!.id).toBe(first.record.methods[2]!.id);
      expect(second.record.methods[1]).toMatchObject({ id: bank.id, bankSharedConfirmedAt: at(1), bankSharedConfirmedByUserId: owner.user.id });
      // Another account: the consent is stamped again. PAY_LINK comes back as a new row.
      const third = await store.payMethods.replace({ organizationId: org, methods: [way('BANK_TRANSFER', { paymentAccountId: '00000000-0000-4000-8000-0000000000a2' }), way('PAY_LINK', { url: 'https://pay.example.test/r2' })], expectedVersion: 3, userId: other.user.id, at: at(4) });
      if (third.kind !== 'updated') throw new Error(third.kind);
      expect(third.record.methods[0]).toMatchObject({ id: bank.id, bankSharedConfirmedAt: at(4), bankSharedConfirmedByUserId: other.user.id });
      expect(third.record.methods[1]!.id).not.toBe(first.record.methods[1]!.id);
      expect((await store.payMethods.get(org)).methods).toHaveLength(2);
    });

    it('customerPayMethods: a customer’s choice of their profile only; clear goes back to the business', async () => {
      const store = await makeStore();
      const owner = await person(store);
      const other = await person(store);
      const customer = await store.customers.create({ organizationId: owner.org.id, name: 'Acme', email: null, phone: null, notes: null }, at(0));
      const ids = ['00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2'];
      expect(await store.customerPayMethods.get(owner.org.id, customer.id)).toBeNull();
      expect(await store.customerPayMethods.set({ organizationId: other.org.id, customerId: customer.id, payMethodIds: ids, userId: other.user.id, at: at(1) })).toBeNull();
      expect(await store.customerPayMethods.set({ organizationId: owner.org.id, customerId: customer.id, payMethodIds: ids, userId: owner.user.id, at: at(1) })).toMatchObject({ customerId: customer.id, payMethodIds: ids, updatedByUserId: owner.user.id });
      expect((await store.customerPayMethods.set({ organizationId: owner.org.id, customerId: customer.id, payMethodIds: [], userId: owner.user.id, at: at(2) }))!.payMethodIds).toEqual([]);
      expect((await store.customerPayMethods.get(owner.org.id, customer.id))!.payMethodIds).toEqual([]);
      expect(await store.customerPayMethods.get(other.org.id, customer.id)).toBeNull();
      expect(await store.customerPayMethods.clear(other.org.id, customer.id)).toBe(false);
      expect(await store.customerPayMethods.clear(owner.org.id, customer.id)).toBe(true);
      expect(await store.customerPayMethods.get(owner.org.id, customer.id)).toBeNull();
    });

    it('statementLinks.setPay: a send’s snapshot and window on a live link of the profile; none before it', async () => {
      const store = await makeStore();
      const owner = await person(store);
      const customer = await store.customers.create({ organizationId: owner.org.id, name: 'Acme', email: null, phone: null, notes: null }, at(0));
      const id = crypto.randomUUID();
      const { link } = await store.statementLinks.create({ id, organizationId: owner.org.id, customerId: customer.id, currency: 'ILS', language: 'en', tokenDigest: unique().padEnd(64, 'x'), createdByUserId: owner.user.id, at: at(1) });
      expect(link).toMatchObject({ payMethodIds: null, payDetailsUntil: null });
      const ids = ['00000000-0000-4000-8000-0000000000c1'];
      expect(await store.statementLinks.setPay({ organizationId: owner.org.id, id: crypto.randomUUID(), payMethodIds: ids, payDetailsUntil: at(9) })).toBeNull();
      expect(await store.statementLinks.setPay({ organizationId: owner.org.id, id, payMethodIds: ids, payDetailsUntil: at(9), language: 'ar' })).toMatchObject({ payMethodIds: ids, payDetailsUntil: at(9), language: 'ar' });
      expect(await store.statementLinks.setPay({ organizationId: owner.org.id, id, payMethodIds: [], payDetailsUntil: at(10) })).toMatchObject({ payMethodIds: [], payDetailsUntil: at(10), language: 'ar' });
      expect((await store.statementLinks.getById(owner.org.id, id))!.payMethodIds).toEqual([]);
      await store.statementLinks.revoke({ organizationId: owner.org.id, id, at: at(11) });
      expect(await store.statementLinks.setPay({ organizationId: owner.org.id, id, payMethodIds: ids, payDetailsUntil: at(12) })).toBeNull();
    });
  });
}
