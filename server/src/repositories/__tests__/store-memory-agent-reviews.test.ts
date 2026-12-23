import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreAgentReviewsContract } from './store-contract-agent-reviews.js';

describeLedgerStoreAgentReviewsContract('Memory', async () => new MemoryLedgerStore());
