import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreMonthCloseContract } from './store-contract-month-close.js';
import { describeLedgerStoreBillsMonthCloseContract } from './store-contract-bills-month-close.js';

describeLedgerStoreMonthCloseContract('Memory', async () => new MemoryLedgerStore());
describeLedgerStoreBillsMonthCloseContract('Memory', async () => new MemoryLedgerStore());
