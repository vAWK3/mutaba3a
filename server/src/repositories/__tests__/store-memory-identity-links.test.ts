import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreIdentityLinksContract } from './store-contract-identity-links.js';

describeLedgerStoreIdentityLinksContract('Memory', async () => new MemoryLedgerStore());
