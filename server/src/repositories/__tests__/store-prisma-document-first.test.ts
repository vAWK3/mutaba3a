import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreDocumentFirstContract } from './store-contract-document-first.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore document-first contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  // The check constraint expense_receipts_document_kind_check (MUT-1799) does not list these two, so Postgres refuses them.
  describeLedgerStoreDocumentFirstContract('Prisma', async () => store, { unstorableKinds: ['DELIVERY_NOTE', 'ORDER'] });
}
