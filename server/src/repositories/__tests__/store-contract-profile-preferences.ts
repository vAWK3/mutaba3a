import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2121 storage contract: `users.setProfilePreferences` writes the default profile and the Hide Personal flag
 * atomically, leaves a key that is not given alone, clears the default on null, and reads back through `getById`.
 * Both stores run it (Memory always, Prisma when MUTABA3A_TEST_DATABASE_URL is set).
 */
export function describeProfilePreferencesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = new Date('2026-12-17T09:00:00Z');
  const PROFILE = '5b0a4f0e-3b0f-4d3a-8f55-0d6f2b0f9a11';

  async function person(store: LedgerStore) {
    const { user } = await store.users.create({ email: `pref-${unique()}@studio.ps`, displayName: 'Rana', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    return user;
  }

  describe(`${name} users.setProfilePreferences (MUT-2121)`, () => {
    it('starts with no default and Personal shown', async () => {
      const store = await makeStore();
      const user = await person(store);
      expect(user.defaultProfileId ?? null).toBeNull();
      expect(user.personalHidden ?? false).toBe(false);
    });

    it('writes both, then only the key given, and clears the default on null', async () => {
      const store = await makeStore();
      const user = await person(store);
      const both = await store.users.setProfilePreferences(user.id, { defaultProfileId: PROFILE, personalHidden: true }, at);
      expect(both).toMatchObject({ defaultProfileId: PROFILE, personalHidden: true });
      const hiddenOnly = await store.users.setProfilePreferences(user.id, { personalHidden: false }, at);
      expect(hiddenOnly).toMatchObject({ defaultProfileId: PROFILE, personalHidden: false });
      const cleared = await store.users.setProfilePreferences(user.id, { defaultProfileId: null }, at);
      expect(cleared).toMatchObject({ defaultProfileId: null, personalHidden: false });
      expect(await store.users.getById(user.id)).toMatchObject({ defaultProfileId: null, personalHidden: false });
    });

    it('is idempotent and answers null for an unknown person', async () => {
      const store = await makeStore();
      const user = await person(store);
      await store.users.setProfilePreferences(user.id, { personalHidden: true }, at);
      expect(await store.users.setProfilePreferences(user.id, { personalHidden: true }, at)).toMatchObject({ personalHidden: true });
      expect(await store.users.setProfilePreferences('00000000-0000-4000-8000-000000000000', { personalHidden: true }, at)).toBeNull();
    });
  });
}
