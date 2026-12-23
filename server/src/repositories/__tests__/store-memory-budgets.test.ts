import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBudgetsContract } from './store-contract-budgets.js';

describeLedgerStoreBudgetsContract('Memory', async () => new MemoryLedgerStore());
