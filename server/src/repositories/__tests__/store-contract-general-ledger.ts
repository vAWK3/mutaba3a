import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addAccount, deleteAccount, openBooks, putMapping, updateAccount } from '../../general-ledger/service.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1280 contract, in memory and on Postgres: opening books seeds the chart in the profile's default currency, once;
 * accounts and mappings keep their versions; a refused write leaves nothing; the default currency is then locked. The
 * Postgres store is shared with other suites, so each check reads only what it wrote.
 */
export function describeGeneralLedgerStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = new Date('2026-12-22T08:00:00Z');

  async function books(store: LedgerStore) {
    const { user } = await store.users.create({ email: `t-${unique()}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `b-${unique()}`, defaultCurrency: 'USD', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at }, 5, { actorId: user.id, requestId: null });
    if (made.kind === 'limit') throw new Error('no profile');
    return { organization: made.organization, userId: user.id };
  }

  describe(`${name} general ledger store (MUT-1280)`, () => {
    it('opens once, with the whole chart and the profile’s currency', async () => {
      const store = await makeStore();
      const { organization } = await books(store);
      expect((await store.generalLedger.read(organization.id)).books).toBeNull();
      const opened = await openBooks(store, organization, { at, status: 'REPLAYING' });
      expect(opened).toMatchObject({ homeCurrency: 'USD', template: 'LICENSED', status: 'REPLAYING', activatedAt: null });
      const chart = await store.generalLedger.read(organization.id);
      expect(chart.accounts).toHaveLength(39);
      expect(new Set(chart.accounts.flatMap((a) => a.systemRole ?? [])).size).toBe(19);
      await expect(openBooks(store, organization, { at, status: 'REPLAYING' })).rejects.toMatchObject({ details: { reason: 'BOOKS_OPEN' } });
    });

    it('two writes of one code leave one account', async () => {
      const store = await makeStore();
      const { organization } = await books(store);
      await openBooks(store, organization, { at, status: 'ACTIVE' });
      const input = { code: '5315', nameAr: 'ماء', nameEn: 'Water', nameHe: 'מים', type: 'EXPENSE' as const };
      const results = await Promise.allSettled([addAccount(store, organization.id, input), addAccount(store, organization.id, input)]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect((await store.generalLedger.read(organization.id)).accounts.filter((a) => a.code === '5315')).toHaveLength(1);
    });

    it('edits, maps and deletes under versions', async () => {
      const store = await makeStore();
      const { organization } = await books(store);
      await openBooks(store, organization, { at, status: 'ACTIVE' });
      const account = await addAccount(store, organization.id, { code: '5315', nameAr: 'ماء', nameEn: 'Water', nameHe: 'מים', type: 'EXPENSE' });
      await updateAccount(store, organization.id, account.id, 1, { nameEn: 'Water bills' });
      const key = 'CASH';
      await putMapping(store, organization.id, { kind: 'PAYMENT_METHOD', key, accountId: account.id, expectedVersion: null });
      await expect(deleteAccount(store, organization.id, account.id, 2)).rejects.toMatchObject({ details: { reason: 'ACCOUNT_MAPPED' } });
      await putMapping(store, organization.id, { kind: 'PAYMENT_METHOD', key, accountId: null, expectedVersion: 1 });
      await deleteAccount(store, organization.id, account.id, 2);
      const chart = await store.generalLedger.read(organization.id);
      expect([chart.mappings, chart.accounts.some((a) => a.id === account.id)]).toEqual([[], false]);
    });

    it('locks the default currency once the books are open', async () => {
      const store = await makeStore();
      const { organization, userId } = await books(store);
      await openBooks(store, organization, { at, status: 'ACTIVE' });
      const audit = { actorId: userId, requestId: randomUUID(), fields: ['defaultCurrency'], preset: null };
      expect((await store.organizations.updateOwned(organization.id, userId, organization.version, { defaultCurrency: 'ILS' }, null, at, audit)).kind).toBe('ledger_locked');
      expect(await store.organizations.updateOwned(organization.id, userId, organization.version, { profileType: 'PERSONAL' }, null, at, audit)).toEqual({ kind: 'ledger_locked', field: 'profileType' });
      expect((await store.organizations.updateOwned(organization.id, userId, organization.version, { defaultCurrency: 'USD', name: 'Studio 2' }, null, at, audit)).kind).toBe('updated');
    });
  });
}
