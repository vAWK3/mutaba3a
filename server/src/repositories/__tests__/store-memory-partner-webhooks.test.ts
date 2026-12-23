import { MemoryLedgerStore } from '../memory.js';
import { describePartnerWebhooksContract } from './store-contract-partner-webhooks.js';

describePartnerWebhooksContract('Memory', async () => new MemoryLedgerStore());
