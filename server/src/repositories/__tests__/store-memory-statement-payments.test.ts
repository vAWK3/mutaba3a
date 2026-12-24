import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreStatementPaymentsContract } from './store-contract-statement-payments.js';

describeLedgerStoreStatementPaymentsContract('Memory', async () => new MemoryLedgerStore());
