import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePeopleContract } from './store-contract-people.js';

describeLedgerStorePeopleContract('Memory', async () => new MemoryLedgerStore());
