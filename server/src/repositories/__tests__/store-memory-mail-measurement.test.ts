import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreMailMeasurementContract } from './store-contract-mail-measurement.js';

describeLedgerStoreMailMeasurementContract('Memory', async () => new MemoryLedgerStore());
