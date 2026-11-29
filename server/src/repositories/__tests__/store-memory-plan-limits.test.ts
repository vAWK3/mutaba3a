import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStorePlanLimitsContract } from './store-contract-plan-limits.js';

describeLedgerStorePlanLimitsContract('Memory', async () => new MemoryLedgerStore());
