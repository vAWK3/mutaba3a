import { MemoryLedgerStore } from '../memory.js';
import { describeSupportStoreContract } from './store-contract-support.js';

describeSupportStoreContract('Memory', async () => new MemoryLedgerStore());
