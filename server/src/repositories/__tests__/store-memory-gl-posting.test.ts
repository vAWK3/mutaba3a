import { enableMemoryPosting } from '../memory-gl-posting.js';
import { MemoryLedgerStore } from '../memory.js';
import { describePostingStoreContract } from './store-contract-gl-posting.js';

describePostingStoreContract('Memory', async () => {
  const store = new MemoryLedgerStore();
  enableMemoryPosting(store, { now: () => new Date('2026-12-22T12:00:00Z') });
  return store;
});
