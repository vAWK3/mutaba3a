import { MemoryLedgerStore } from '../memory.js';
import { describeCollectionCasesStoreContract } from './store-contract-collection-cases.js';

describeCollectionCasesStoreContract('Memory', async () => new MemoryLedgerStore());
