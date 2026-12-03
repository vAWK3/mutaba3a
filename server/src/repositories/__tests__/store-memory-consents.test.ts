import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreConsentsContract } from './store-contract-consents.js';

describeLedgerStoreConsentsContract('Memory', async () => new MemoryLedgerStore());
