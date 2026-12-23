import { MemoryJournal } from '../memory-gl-journal.js';
import { MemoryLedgerStore } from '../memory.js';
import { describePartnerEventsContract } from './store-contract-gl-partner-events.js';

describePartnerEventsContract('Memory', async (posting) => {
  const store = new MemoryLedgerStore();
  store.generalLedger.journal = new MemoryJournal(store.generalLedger, posting);
  return store;
});
