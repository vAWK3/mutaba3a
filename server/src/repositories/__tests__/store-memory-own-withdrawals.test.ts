import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreOwnWithdrawalsContract } from './store-contract-own-withdrawals.js';

describeLedgerStoreOwnWithdrawalsContract('Memory', async () => new MemoryLedgerStore());
