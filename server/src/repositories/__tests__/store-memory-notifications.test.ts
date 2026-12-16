import { MemoryLedgerStore } from '../memory.js';
import { describeNotificationsStoreContract } from './store-contract-notifications.js';

describeNotificationsStoreContract('Memory', async () => new MemoryLedgerStore());
