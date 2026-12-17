import { MemoryLedgerStore } from '../memory.js';
import { describeAccountingExportStoreContract } from './store-contract-accounting-export.js';

describeAccountingExportStoreContract('Memory', async () => new MemoryLedgerStore());
