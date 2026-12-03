import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreBooksCheckContract } from './store-contract-books-check.js';

describeLedgerStoreBooksCheckContract('Memory', async () => new MemoryLedgerStore());
