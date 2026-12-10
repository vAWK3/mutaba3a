import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreClientRecordContract } from './store-contract-client-records.js';

describeLedgerStoreClientRecordContract('Memory', async () => new MemoryLedgerStore());
