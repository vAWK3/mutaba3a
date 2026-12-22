import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { openBooks } from '../../general-ledger/service.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeGeneralLedgerStoreContract } from './store-contract-general-ledger.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma general ledger store contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeGeneralLedgerStoreContract('Prisma', async () => store);

  describe('the database itself (MUT-1280)', () => {
    const client = new PrismaClient({ datasourceUrl: url });
    afterAll(() => client.$disconnect());

    it('keeps one account per system role in a profile, and lets a whole chart go at once', async () => {
      const unique = randomUUID().slice(0, 8);
      const at = new Date();
      const { user, personalOrganization } = await store.users.create({ email: `t-${unique}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
      const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `b-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at }, 5, { actorId: user.id, requestId: null });
      if (made.kind === 'limit') throw new Error(`no profile for ${personalOrganization.id}`);
      const organizationId = made.organization.id;
      await openBooks(store, made.organization, { at, status: 'ACTIVE' });
      const account = { organizationId, nameAr: 'أ', nameEn: 'A', nameHe: 'א', type: 'ASSET' as const, allowManual: true };
      await expect(client.glAccount.create({ data: { ...account, id: randomUUID(), code: '1101', systemRole: 'CASH' } })).rejects.toThrow(/Unique constraint/);
      const cash = await client.glAccount.findFirstOrThrow({ where: { organizationId, code: '1100' } });
      await client.glAccount.create({ data: { ...account, id: randomUUID(), code: '1101', parentId: cash.id } });
      await client.glAccount.deleteMany({ where: { organizationId } });
      expect(await client.glAccount.count({ where: { organizationId } })).toBe(0);
    });
  });
}
