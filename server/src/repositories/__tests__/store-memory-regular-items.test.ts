import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreRegularItemsContract } from './store-contract-regular-items.js';

describeLedgerStoreRegularItemsContract('Memory', async () => new MemoryLedgerStore());
