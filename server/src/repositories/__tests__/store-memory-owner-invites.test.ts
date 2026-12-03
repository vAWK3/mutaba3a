import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreOwnerInvitesContract } from './store-contract-owner-invites.js';

describeLedgerStoreOwnerInvitesContract('Memory', async () => new MemoryLedgerStore());
