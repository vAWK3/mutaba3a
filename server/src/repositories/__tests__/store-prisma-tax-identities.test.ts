import { readFileSync } from 'node:fs';
import type { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreTaxIdentityContract } from './store-contract-tax-identities.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore tax identity contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreTaxIdentityContract('Prisma', async () => store);

  /** MUT-1406 AC 2: the migration's backfill statement, run again over fixture issuer rows of each dealer type. */
  describe('the MUT-1406 migration backfill', () => {
    const sql = readFileSync(new URL('../../../prisma/migrations/20261208100000_mut1406_tax_identity/migration.sql', import.meta.url), 'utf8');
    const backfill = sql.slice(sql.indexOf('INSERT INTO "profile_tax_identities"'));

    it('one row per business profile with issuer details: name, type, the company number for 51/52/58 only, fieldChanges {}', async () => {
      const unique = () => Math.random().toString(36).slice(2, 10);
      const at = new Date(Date.UTC(2026, 11, 8, 9, 0, 0));
      const { user } = await store.users.create({ email: `bf-${unique()}@studio.ps`, displayName: 'B', passwordHash: 'x', locale: 'ar', personal: { name: 'P', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
      const rows: Array<[string, string, 'LICENSED' | 'EXEMPT' | 'COMPANY' | 'NONPROFIT']> = [['123456782', 'Person', 'LICENSED'], ['000000018', 'Exempt', 'EXEMPT'], ['515251312', 'Co', 'COMPANY'], ['580000008', 'Npo', 'NONPROFIT']];
      const ids: string[] = [];
      for (const [vatId, legalName, dealerType] of rows) {
        const created = await store.organizations.createOwned(user.id, { name: legalName, slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at }, 10, { actorId: user.id, requestId: null });
        if (created.kind !== 'created') throw new Error('cap');
        ids.push(created.organization.id);
        await store.issuing.putIssuer(created.organization.id, { legalName, vatId, dealerType, vatIdScheme: 'IL_TAX_ID', country: 'IL', address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' }, null, at);
      }
      const personal = (await store.organizations.list()).find((o) => o.personalOwnerUserId === user.id)!;
      await store.issuing.putIssuer(personal.id, { legalName: 'Me', vatId: '123456782', dealerType: 'EXEMPT', vatIdScheme: 'IL_TAX_ID', country: 'IL', address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' }, null, at);
      const prisma = (store as unknown as { prisma: PrismaClient }).prisma;
      await prisma.profileTaxIdentity.deleteMany({ where: { organizationId: { in: [...ids, personal.id] } } });
      await prisma.$executeRawUnsafe(backfill);
      await prisma.$executeRawUnsafe(backfill); // idempotent (ON CONFLICT DO NOTHING)
      const got = await prisma.profileTaxIdentity.findMany({ where: { organizationId: { in: [...ids, personal.id] } } });
      const byId = new Map(got.map((r) => [r.organizationId, r]));
      expect(got).toHaveLength(4);
      expect(byId.get(ids[0]!)).toMatchObject({ legalName: 'Person', businessType: 'LICENSED', incomeTaxTrack: null, companyNumber: null, idNumberSealed: null, fieldChanges: {}, version: 1 });
      expect(byId.get(ids[1]!)).toMatchObject({ businessType: 'EXEMPT', companyNumber: null });
      expect(byId.get(ids[2]!)).toMatchObject({ businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', companyNumber: '515251312' });
      expect(byId.get(ids[3]!)).toMatchObject({ businessType: 'NONPROFIT', companyNumber: '580000008' });
      expect(byId.get(ids[0]!)!.answeredAt).toEqual(at);
    });
  });
}
