import { MemoryLedgerStore } from '../memory.js';
import { describeBackgroundJobsContract } from './store-contract-background-jobs.js';

describeBackgroundJobsContract('Memory', async () => new MemoryLedgerStore());
