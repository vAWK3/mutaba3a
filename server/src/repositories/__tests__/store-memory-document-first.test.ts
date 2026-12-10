import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreDocumentFirstContract } from './store-contract-document-first.js';

describeLedgerStoreDocumentFirstContract('Memory', async () => new MemoryLedgerStore());
