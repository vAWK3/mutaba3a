import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { featureOn } from '../feature-grants.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2322 (plan T9): Collections is on for a request when COLLECTIONS is on (an environment flag only, never a
 * per-person grant: a grant would open it in production for a country not yet approved, MUT-2326) and customer reminders are
 * on for the person (it sends its steps through Remind).
 */
export async function collectionsOn(c: Context<AppEnv>, store: Pick<LedgerStore, 'features'>): Promise<boolean> {
  return c.get('collections') === true && (await featureOn(c, store, 'customer_reminders'));
}
