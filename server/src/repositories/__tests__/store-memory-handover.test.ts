import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreHandoverContract } from './store-contract-handover.js';

describeLedgerStoreHandoverContract('Memory', async () => new MemoryLedgerStore());
