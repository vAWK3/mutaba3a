import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreIssuedStatesContract } from './store-contract-issued-states.js';
import { describeLedgerStoreIssuingContract } from './store-contract-issuing.js';

describeLedgerStoreIssuingContract('Memory', async () => new MemoryLedgerStore());
describeLedgerStoreIssuedStatesContract('Memory', async () => new MemoryLedgerStore());
