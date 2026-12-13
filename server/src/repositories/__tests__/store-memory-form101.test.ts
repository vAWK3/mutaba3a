import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreForm101Contract } from './store-contract-form101.js';

describeLedgerStoreForm101Contract('Memory', async () => new MemoryLedgerStore());
