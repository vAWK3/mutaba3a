import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePayrollContract } from './store-contract-payroll.js';

describeLedgerStorePayrollContract('Memory', async () => new MemoryLedgerStore());
