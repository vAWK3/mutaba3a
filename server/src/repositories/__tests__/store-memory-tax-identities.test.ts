import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreTaxIdentityContract } from './store-contract-tax-identities.js';

describeLedgerStoreTaxIdentityContract('Memory', async () => new MemoryLedgerStore());
