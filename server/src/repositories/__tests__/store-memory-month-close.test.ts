import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreMonthCloseContract } from './store-contract-month-close.js';

describeLedgerStoreMonthCloseContract('Memory', async () => new MemoryLedgerStore());
