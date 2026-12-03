import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreStatementChoicesContract } from './store-contract-statement-choices.js';

describeLedgerStoreStatementChoicesContract('Memory', async () => new MemoryLedgerStore());
