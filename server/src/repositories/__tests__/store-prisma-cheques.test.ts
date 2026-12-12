import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreChequeContract } from './store-contract-cheques.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore cheques contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreChequeContract('Prisma', async () => store);

  describe('Prisma cheque list (MUT-1623 G3)', () => {
    const client = new PrismaClient({ datasources: { db: { url } }, log: [{ emit: 'event', level: 'query' }] });
    const counted = new PrismaLedgerStore(client);
    const queries: string[] = [];
    client.$on('query', (e) => queries.push(e.query));
    afterAll(() => client.$disconnect());

    async function profileWith(cheques: number): Promise<string> {
      const unique = () => Math.random().toString(36).slice(2, 10);
      const at = new Date(Date.UTC(2026, 11, 8, 9, 0, 0));
      const { user, personalOrganization } = await counted.users.create({
        email: `rows-${unique()}@shop-${unique()}.ps`,
        displayName: 'Owner',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        personal: { name: `Shop ${unique()}`, slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at,
      });
      const customer = await counted.customers.create({ organizationId: personalOrganization.id, name: 'Haddad', email: null, phone: null, notes: null }, at);
      for (let i = 0; i < cheques; i++) {
        await counted.payments.create(
          {
            organizationId: personalOrganization.id, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 1_000n, receivedOn: '2026-12-08', method: 'CHEQUE', reference: null, receiptNumber: null,
            notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [],
            cheque: { number: String(100 + i), bankCode: '12', branch: '600', account: '987654321', maturityOn: '2027-01-15', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-12-08', recordedOn: '2026-12-08', bundleId: null },
          },
          at,
        );
      }
      return personalOrganization.id;
    }

    async function queriesFor(organizationId: string): Promise<number> {
      queries.length = 0;
      const page = await counted.cheques.list(organizationId, { toClear: true }, { limit: 50, cursor: null });
      expect(page.items.every((row) => row.counterparty?.name === 'Haddad')).toBe(true);
      return queries.filter((q) => !/^(BEGIN|COMMIT|SELECT 1)/i.test(q)).length;
    }

    it('reads the same number of queries for one row as for six: no read per row', async () => {
      const one = await queriesFor(await profileWith(1));
      const six = await queriesFor(await profileWith(6));
      expect(six).toBe(one);
      expect(one).toBeLessThanOrEqual(5);
    });
  });
}
