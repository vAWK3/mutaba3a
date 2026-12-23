import { MemoryLedgerStore } from '../memory.js';
import { describePartnerDevicesContract } from './store-contract-partner-devices.js';

describePartnerDevicesContract('Memory', async () => new MemoryLedgerStore());
