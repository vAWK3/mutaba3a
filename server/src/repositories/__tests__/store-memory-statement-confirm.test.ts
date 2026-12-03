import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreStatementConfirmContract } from './store-contract-statement-confirm.js';

describeLedgerStoreStatementConfirmContract('Memory', async () => new MemoryLedgerStore());
