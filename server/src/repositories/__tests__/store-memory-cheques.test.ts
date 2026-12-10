import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreChequeContract } from './store-contract-cheques.js';

describeLedgerStoreChequeContract('Memory', async () => new MemoryLedgerStore());
