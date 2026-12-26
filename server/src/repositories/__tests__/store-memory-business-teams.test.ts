import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBusinessTeamsContract } from './store-contract-business-teams.js';

describeLedgerStoreBusinessTeamsContract('Memory', async () => new MemoryLedgerStore());
