import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBillingInvoicesContract } from './store-contract-billing-invoices.js';

describeLedgerStoreBillingInvoicesContract('Memory', async () => new MemoryLedgerStore());
