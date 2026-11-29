import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreFirmRolesContract } from './store-contract-firm-roles.js';

describeLedgerStoreFirmRolesContract('Memory', async () => new MemoryLedgerStore());
