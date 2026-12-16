import { MemoryLedgerStore } from '../memory.js';
import { describeBusinessBrandStoreContract } from './store-contract-business-brand.js';

describeBusinessBrandStoreContract('Memory', async () => new MemoryLedgerStore());
