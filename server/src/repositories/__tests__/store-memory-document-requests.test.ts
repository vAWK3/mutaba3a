import { MemoryLedgerStore } from '../memory.js';
import { describeDocumentRequestsContract } from './store-contract-document-requests.js';

describeDocumentRequestsContract('Memory', async () => new MemoryLedgerStore());
