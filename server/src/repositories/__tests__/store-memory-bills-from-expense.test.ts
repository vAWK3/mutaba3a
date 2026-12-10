import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBillFromExpenseContract } from './store-contract-bills-from-expense.js';

describeLedgerStoreBillFromExpenseContract('Memory', async () => new MemoryLedgerStore());
