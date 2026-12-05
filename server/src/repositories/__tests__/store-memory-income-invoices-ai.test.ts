import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreIncomeInvoicesAiContract } from './store-contract-income-invoices-ai.js';

describeLedgerStoreIncomeInvoicesAiContract('Memory', async () => new MemoryLedgerStore());
