import { MemoryLedgerStore } from '../memory.js';
import { describeDocumentRequestBatchesContract } from './store-contract-document-request-batches.js';

describeDocumentRequestBatchesContract('Memory', async () => new MemoryLedgerStore());
