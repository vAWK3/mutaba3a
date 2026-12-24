import { MemoryLedgerStore } from '../memory.js';
import { describeUnassignedContract } from './store-contract-unassigned.js';

describeUnassignedContract('Memory', async () => new MemoryLedgerStore());
