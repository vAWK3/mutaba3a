import { PrismaClient } from '@prisma/client';
import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreAccountantMessagesContract } from './store-contract-accountant-messages.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore accountant messages contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  // MUT-1715: the old per-owner table, which the store no longer writes, read and seeded directly (MUT-1997 drops it).
  const admin = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await admin.$disconnect();
  });
  describeLedgerStoreAccountantMessagesContract('Prisma', async () => store, {
    rowsOf: (_store, recipientUserIds) => admin.accountantMessage.count({ where: { recipientUserId: { in: [...recipientUserIds] } } }),
    seed: async (_store, { threadMessageId, deliveries, at, ...row }) => {
      await admin.accountantMessage.create({ data: { ...row, missingVars: [], createdAt: at } });
      await admin.accountantMessageDelivery.createMany({ data: deliveries.map((d) => ({ ...d, messageId: threadMessageId, recipientUserId: row.recipientUserId, legacyMessageId: row.id, updatedAt: at })) });
    },
  });
}
