import { MemoryLedgerStore } from '../memory.js';
import { describeIssuedPapersContract } from './store-contract-issued-papers.js';

describeIssuedPapersContract('Memory', async () => new MemoryLedgerStore());
