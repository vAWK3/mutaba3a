import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreIncomeInvoiceApprovalsContract } from './store-contract-income-invoice-approvals.js';

describeLedgerStoreIncomeInvoiceApprovalsContract('Memory', async () => new MemoryLedgerStore());
