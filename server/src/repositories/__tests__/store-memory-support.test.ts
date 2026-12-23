import { MemoryLedgerStore } from '../memory.js';
import { describeSupportStoreContract } from './store-contract-support.js';
import { describeAccountantThreadStoreContract } from './store-contract-accountant-threads.js';
import { describeDocumentInquiryStoreContract } from './store-contract-document-inquiries.js';
import { describeThreadFileStoreContract } from './store-contract-thread-files.js';

describeSupportStoreContract('Memory', async () => new MemoryLedgerStore());
describeAccountantThreadStoreContract('Memory', async () => new MemoryLedgerStore());
describeThreadFileStoreContract('Memory', async () => new MemoryLedgerStore());
describeDocumentInquiryStoreContract('Memory', async () => new MemoryLedgerStore());
