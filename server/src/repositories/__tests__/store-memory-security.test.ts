import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreSecurityContract } from './store-contract-security.js';

describeLedgerStoreSecurityContract('Memory', async () => new MemoryLedgerStore());
