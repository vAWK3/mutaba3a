import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreSavingsGoalsContract } from './store-contract-savings-goals.js';

describeLedgerStoreSavingsGoalsContract('Memory', async () => new MemoryLedgerStore());
