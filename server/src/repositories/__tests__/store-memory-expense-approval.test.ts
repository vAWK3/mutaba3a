import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreExpenseApprovalContract } from './store-contract-expense-approval.js';

describeLedgerStoreExpenseApprovalContract('Memory', async () => new MemoryLedgerStore());
