import { MemoryLedgerStore } from '../memory.js';
import { describeReviewsStoreContract } from './store-contract-reviews.js';

describeReviewsStoreContract('Memory', async () => new MemoryLedgerStore());
