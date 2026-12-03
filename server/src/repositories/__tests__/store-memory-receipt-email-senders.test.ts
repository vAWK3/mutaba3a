import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreReceiptEmailSendersContract } from './store-contract-receipt-email-senders.js';

describeLedgerStoreReceiptEmailSendersContract('Memory', async () => new MemoryLedgerStore());
