import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePartnerProfilesContract } from './store-contract-partner-profiles.js';

describeLedgerStorePartnerProfilesContract('Memory', async () => new MemoryLedgerStore());
