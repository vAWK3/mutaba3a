import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreAccountantMessageTemplatesContract } from './store-contract-accountant-message-templates.js';

describeLedgerStoreAccountantMessageTemplatesContract('Memory', async () => new MemoryLedgerStore());
