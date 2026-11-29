import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBillContract } from './store-contract-bills.js';

describeLedgerStoreBillContract('Memory', async () => new MemoryLedgerStore());
