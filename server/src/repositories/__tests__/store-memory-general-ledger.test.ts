import { MemoryLedgerStore } from '../memory.js';
import { describeGeneralLedgerStoreContract } from './store-contract-general-ledger.js';

describeGeneralLedgerStoreContract('Memory', async () => new MemoryLedgerStore());
