import { MemoryLedgerStore } from '../memory.js';
import { describeProfilePreferencesContract } from './store-contract-profile-preferences.js';

describeProfilePreferencesContract('Memory', async () => new MemoryLedgerStore());
