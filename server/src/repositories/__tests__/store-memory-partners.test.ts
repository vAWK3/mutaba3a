import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePartnersContract } from './store-contract-partners.js';

describeLedgerStorePartnersContract('Memory', async () => new MemoryLedgerStore());
