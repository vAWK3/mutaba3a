import { MemoryLedgerStore } from '../memory.js';
import { describePaperCopiesContract } from './store-contract-paper-copies.js';

describePaperCopiesContract('Memory', async () => new MemoryLedgerStore());
