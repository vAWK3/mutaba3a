import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreAccountantMessagesContract } from './store-contract-accountant-messages.js';

describeLedgerStoreAccountantMessagesContract('Memory', async () => new MemoryLedgerStore());
