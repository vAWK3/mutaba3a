import { MemoryLedgerStore } from '../memory.js';
import { describeListSearchContract } from './store-contract-list-search.js';

describeListSearchContract('Memory', async () => new MemoryLedgerStore());
