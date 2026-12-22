import { MemoryLedgerStore } from '../memory.js';
import { describeCollectionsStoreContract } from './store-contract-collections.js';

describeCollectionsStoreContract('Memory', async () => new MemoryLedgerStore());
