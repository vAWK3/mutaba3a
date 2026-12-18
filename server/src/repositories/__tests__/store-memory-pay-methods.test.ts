import { MemoryLedgerStore } from '../memory.js';
import { describePayMethodsStoreContract } from './store-contract-pay-methods.js';

describePayMethodsStoreContract('Memory', async () => new MemoryLedgerStore());
