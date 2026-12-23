import { MemoryLedgerStore } from '../memory.js';
import { describeEntitlementsContract } from './store-contract-entitlements.js';

describeEntitlementsContract('Memory', async () => new MemoryLedgerStore());
