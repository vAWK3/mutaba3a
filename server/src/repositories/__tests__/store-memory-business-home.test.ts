import { MemoryLedgerStore } from '../memory.js';
import { describeBusinessHomeStoreContract } from './store-contract-business-home.js';

describeBusinessHomeStoreContract('Memory', async () => new MemoryLedgerStore());
