import type { LedgerStore } from '../repositories/ports.js';
import { malafatGrantOf } from './entitlement.js';

/**
 * Which of these businesses Malafat covers now, by the resolver's rule 1 (entitlement.ts): connected and, with
 * MALAFAT_PAYS on (MUT-2812), only while the Malafat grant runs. For the caps, which count businesses without
 * resolving each one.
 */
export async function malafatCovered(store: Pick<LedgerStore, 'integrations' | 'billing'>, organizationIds: readonly string[], now: Date): Promise<Set<string>> {
  if (organizationIds.length === 0) return new Set();
  const connected = (await store.integrations.listByOrganizationsAndProvider(organizationIds, 'MALAFAT')).filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId);
  if (!store.billing.malafatPays || connected.length === 0) return new Set(connected);
  const { grants } = await store.billing.factsFor({ ownerUserIds: [], organizationIds: connected });
  return new Set(connected.filter((id) => malafatGrantOf(id, grants, now)));
}
