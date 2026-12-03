import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreFirmInvitationsContract } from './store-contract-firm-invitations.js';

describeLedgerStoreFirmInvitationsContract('Memory', async () => new MemoryLedgerStore());
