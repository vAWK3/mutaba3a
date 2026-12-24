import { MemoryLedgerStore } from '../memory.js';
import { describePaperTypesContract } from './store-contract-paper-types.js';

describePaperTypesContract('Memory', async () => new MemoryLedgerStore());
