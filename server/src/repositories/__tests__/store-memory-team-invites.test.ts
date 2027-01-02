import { MemoryLedgerStore } from '../memory.js';
import { describeTeamInviteStoreContract } from './store-contract-team-invites.js';

describeTeamInviteStoreContract('Memory', async () => new MemoryLedgerStore());
