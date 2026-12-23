import { afterAll, describe, it } from 'vitest';
import type { Posting } from '../../general-ledger/journal.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describePartnerEventsContract } from './store-contract-gl-partner-events.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma partner events contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  let current: Posting = { rules: {}, reader: { load: async () => null, dependents: async () => [] } };
  const store = PrismaLedgerStore.connect(url, { posting: () => current });
  afterAll(() => store.disconnect());
  describePartnerEventsContract('Prisma', async (posting) => {
    current = posting;
    return store;
  });
}
