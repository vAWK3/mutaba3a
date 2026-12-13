import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-1881 follow-up (ADR-514 d4, ADR-541 §6, ADR-544): what a partner app may read about one profile's entitlements.
 *
 * MUT-1751's catalog (per-profile entitlements by key, the add-on that grants `hr.work_hours`) has no tables on this
 * server yet, so nothing can grant a key today: every known key answers `granted: false`, and so does an unknown one.
 * The wire contract is what an app codes against now; the day the catalog lands, `grantedKeys` reads it and nothing
 * else here changes. Nothing is invented in the meantime: no flag, no tier-to-key rule.
 */
export const PARTNER_ENTITLEMENT_KEYS = ['hr.work_hours'] as const;

export interface EntitlementAnswer {
  key: string;
  granted: boolean;
}

/** The keys this profile holds. Empty until the catalog (MUT-1751) exists; the one place that changes then. */
async function grantedKeys(): Promise<ReadonlySet<string>> {
  return new Set();
}

/** The profile a partner app is connected to, or null: another app's, an unknown one and a disconnected one look alike. */
export async function connectedProfile(store: LedgerStore, provider: IntegrationProvider, profileId: string) {
  const integration = await store.integrations.findByOrganizationAndProvider(profileId, provider);
  return integration?.status === 'CONNECTED' ? integration : null;
}

/** `key` given: just that key (unknown grants nothing); absent: every known key, in catalog order. */
export async function entitlementsOf(key?: string): Promise<EntitlementAnswer[]> {
  const granted = await grantedKeys();
  const keys = key === undefined ? PARTNER_ENTITLEMENT_KEYS : [key];
  return keys.map((k) => ({ key: k, granted: granted.has(k) }));
}
