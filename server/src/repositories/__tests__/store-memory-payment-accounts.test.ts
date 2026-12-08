import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePaymentAccountContract } from './store-contract-payment-accounts.js';

describeLedgerStorePaymentAccountContract('Memory', async () => new MemoryLedgerStore());
