import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreProjectsV2Contract } from './store-contract-projects-v2.js';

describeLedgerStoreProjectsV2Contract('Memory', async () => new MemoryLedgerStore());
