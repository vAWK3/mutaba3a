import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBillingDetailsContract } from './store-contract-billing-details.js';

describeLedgerStoreBillingDetailsContract('Memory', async () => new MemoryLedgerStore());
