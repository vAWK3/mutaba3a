import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeSupportStoreContract } from './store-contract-support.js';
import { describeAccountantThreadStoreContract } from './store-contract-accountant-threads.js';
import { describeDocumentInquiryStoreContract } from './store-contract-document-inquiries.js';
import { describeThreadFileStoreContract } from './store-contract-thread-files.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma support store contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeSupportStoreContract('Prisma', async () => store);
  describeAccountantThreadStoreContract('Prisma', async () => store);
  describeThreadFileStoreContract('Prisma', async () => store);
  describeDocumentInquiryStoreContract('Prisma', async () => store);
}
