import { MemoryLedgerStore } from '../memory.js';
import { describeSupportStoreContract } from './store-contract-support.js';
import { describeAccountantThreadStoreContract } from './store-contract-accountant-threads.js';

describeSupportStoreContract('Memory', async () => new MemoryLedgerStore());
describeAccountantThreadStoreContract('Memory', async () => new MemoryLedgerStore());
