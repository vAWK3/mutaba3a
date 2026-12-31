import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreJoinPaymentsContract } from './store-contract-join-payments.js';

describeLedgerStoreJoinPaymentsContract('Memory', async () => new MemoryLedgerStore());
