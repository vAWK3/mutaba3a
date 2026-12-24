import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreDocumentSearchContract } from './store-contract-document-search.js';

describeLedgerStoreDocumentSearchContract('Memory', async () => new MemoryLedgerStore());
