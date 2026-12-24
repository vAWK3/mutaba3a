import { memoryJournalOf } from '../memory-gl-posting.js';
import { MemoryLedgerStore } from '../memory.js';
import { describeTenantIsolationContract } from './store-contract-tenant-isolation.js';
import { watchedMemoryStore } from './tenant-isolation-rows.js';

describeTenantIsolationContract('Memory', async () =>
  watchedMemoryStore(() => {
    const store = new MemoryLedgerStore();
    store.generalLedger.journal = memoryJournalOf(store);
    return store;
  }),
);
