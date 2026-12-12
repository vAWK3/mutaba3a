import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreSupplierCreditContract } from './store-contract-supplier-credits.js';

describeLedgerStoreSupplierCreditContract('Memory', async () => new MemoryLedgerStore());
