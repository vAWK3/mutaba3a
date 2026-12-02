import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreFxDailyContract } from './store-contract-fx-daily.js';

describeLedgerStoreFxDailyContract('Memory', async () => new MemoryLedgerStore());
