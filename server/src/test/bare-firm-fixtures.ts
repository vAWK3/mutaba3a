import { firmOwnerPolicy } from '../operator/firm-owner-policy.js';

/** MUT-2651: vitest only (vitest.config.ts `setupFiles`): existing suites make a firm before anyone is in it. */
firmOwnerPolicy.required = false;
