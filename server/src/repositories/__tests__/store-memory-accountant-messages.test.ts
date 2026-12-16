import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreAccountantMessagesContract } from './store-contract-accountant-messages.js';

describeLedgerStoreAccountantMessagesContract('Memory', async () => new MemoryLedgerStore(), {
  rowsOf: async (store) => (store as MemoryLedgerStore).accountantMessages.legacyRowCountForTests(),
  seed: async (store, { threadMessageId, deliveries, at, ...row }) =>
    (store as MemoryLedgerStore).accountantMessages.seedLegacyForTests({ ...row, missingVars: [], createdAt: at }, threadMessageId, deliveries.map((d) => ({ ...d, messageId: threadMessageId, recipientUserId: row.recipientUserId })), at),
});
