import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreVatFilterContract } from './store-contract-vat-filters.js';

describeLedgerStoreVatFilterContract('Memory', async () => new MemoryLedgerStore());
