import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { CATALOG_KEYS, catalogItem, visibleTo } from './catalog.js';
import type { EntitlementItem } from './resolve.js';

/**
 * MUT-1881 follow-up (ADR-514 d4, ADR-541 §6, ADR-547): what a partner app reads about one profile by key, granted or
 * not. MUT-1751 (ENTITLEMENTS_API) answers it from the catalog: the items an app can sell. While that is off, as before
 * it: the one key there was, granted to nobody.
 */
export const PARTNER_ENTITLEMENT_KEYS = ['hr.work_hours'] as const;
const SOLD_KEYS: readonly string[] = CATALOG_KEYS.filter((k) => catalogItem(k)!.sellers.length > 0);

export interface EntitlementAnswer {
  key: string;
  granted: boolean;
}

/** The profile a partner app is connected to, or null: another app's, an unknown one and a disconnected one look alike. */
export async function connectedProfile(store: LedgerStore, provider: IntegrationProvider, profileId: string) {
  const integration = await store.integrations.findByOrganizationAndProvider(profileId, provider);
  return integration?.status === 'CONNECTED' ? integration : null;
}

/** MUT-1843: the items as this app, or a member's session (null), sees them (`visibleTo`). */
export const itemsFor = (app: IntegrationProvider | null, items: readonly EntitlementItem[]): EntitlementItem[] => items.filter((i) => visibleTo(app, i.key));

/** `items` as the app sees them. `key` given: just that key (unknown grants nothing); absent: every known key, in catalog order. */
export function answersOf(app: IntegrationProvider, items: readonly EntitlementItem[] | null, key?: string): EntitlementAnswer[] {
  const granted = new Set((items ?? []).filter((i) => i.on).map((i) => i.key));
  const keys = key !== undefined ? [key] : items ? SOLD_KEYS.filter((k) => visibleTo(app, k)) : PARTNER_ENTITLEMENT_KEYS;
  return keys.map((k) => ({ key: k, granted: granted.has(k) }));
}
