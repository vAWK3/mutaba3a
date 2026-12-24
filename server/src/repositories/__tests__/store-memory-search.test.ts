import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreSearchContract } from './store-contract-search.js';

describeLedgerStoreSearchContract('Memory', async () => new MemoryLedgerStore());
