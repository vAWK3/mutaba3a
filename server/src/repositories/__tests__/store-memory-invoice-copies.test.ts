import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreInvoiceCopiesContract } from './store-contract-invoice-copies.js';

describeLedgerStoreInvoiceCopiesContract('Memory', async () => new MemoryLedgerStore());
