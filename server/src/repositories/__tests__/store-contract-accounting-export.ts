import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1164 contract, in memory and on Postgres: a profile's accounting-export card map (version 0 until the first write,
 * If-Match style versions, a partial write keeps the rest, a no-op write keeps the version). The Postgres store is shared with
 * other suites, so each check reads only what it wrote.
 */
export function describeAccountingExportStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(1990, 4, 5, 8, minute));

  async function profile(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@cards.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { organizationId: personalOrganization.id, userId: user.id };
  }

  describe(`${name} accounting export store (MUT-1164)`, () => {
    it('reads as version 0 with nothing saved, then saves cards with the version it read', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      expect(await store.accountingExport.getCardMap(organizationId)).toEqual({ templateOverride: null, movementTypes: { expense: null, document: null, creditNote: null }, version: 0, cards: new Map() });
      const first = await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '1100', INC1800: '4000' }, templateOverride: 'DOUBLE', movementTypes: { expense: '10' }, expectedVersion: null, updatedBy: userId, now: at(1) });
      expect(first).toMatchObject({ ok: true, changedKeys: ['CASH', 'INC1800'], settingsChanged: true, record: { version: 1, templateOverride: 'DOUBLE', movementTypes: { expense: '10', document: null, creditNote: null } } });
      expect((await store.accountingExport.getCardMap(organizationId)).cards).toEqual(new Map([['CASH', '1100'], ['INC1800', '4000']]));
    });

    it('refuses a stale version and keeps what it holds', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '1' }, expectedVersion: null, updatedBy: userId, now: at(1) });
      expect(await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '2' }, expectedVersion: null, updatedBy: userId, now: at(2) })).toEqual({ ok: false, currentVersion: 1 });
      expect(await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '2' }, expectedVersion: 0, updatedBy: userId, now: at(2) })).toEqual({ ok: false, currentVersion: 1 });
      expect((await store.accountingExport.getCardMap(organizationId)).cards.get('CASH')).toBe('1');
    });

    it('a partial write keeps the other cards; null removes a card or clears the override', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '1', BANK: '2' }, templateOverride: 'ONE_SIDED', movementTypes: { document: '20', creditNote: '30' }, expectedVersion: null, updatedBy: userId, now: at(1) });
      const second = await store.accountingExport.putCardMap(organizationId, { cards: { CASH: null, VATIN: '3' }, templateOverride: null, movementTypes: { document: null }, expectedVersion: 1, updatedBy: userId, now: at(2) });
      expect(second).toMatchObject({ ok: true, changedKeys: ['CASH', 'VATIN'], record: { version: 2, templateOverride: null, movementTypes: { expense: null, document: null, creditNote: '30' } } });
      expect((await store.accountingExport.getCardMap(organizationId)).cards).toEqual(new Map([['BANK', '2'], ['VATIN', '3']]));
    });

    it('a write that changes nothing keeps the version and says so', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      expect(await store.accountingExport.putCardMap(organizationId, { cards: { CASH: null }, expectedVersion: null, updatedBy: userId, now: at(1) })).toMatchObject({ ok: true, changedKeys: [], settingsChanged: false, record: { version: 0 } });
      await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '1' }, expectedVersion: null, updatedBy: userId, now: at(2) });
      expect(await store.accountingExport.putCardMap(organizationId, { cards: { CASH: '1' }, expectedVersion: 1, updatedBy: userId, now: at(3) })).toMatchObject({ ok: true, changedKeys: [], settingsChanged: false, record: { version: 1 } });
    });
  });
}
