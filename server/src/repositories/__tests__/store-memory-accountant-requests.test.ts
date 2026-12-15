import { MemoryLedgerStore } from '../memory.js';
import { describeAccountantRequestStoreContract } from './store-contract-accountant-requests.js';

describeAccountantRequestStoreContract('Memory', async () => new MemoryLedgerStore());
