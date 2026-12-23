import type { ProfileEntitlementRecord } from './resolve.js';

/** MUT-1751 (ADR-519): the stored entitlements, and the version of each profile's whole answer. */
export interface EntitlementRepository {
  /** Every row of the profile that is not revoked, those that have not started or have run out included. */
  liveRows(organizationId: string): Promise<ProfileEntitlementRecord[]>;
  /**
   * The answer as just read. The same digest as last time keeps the version; another one moves it by one. `changed` is
   * false the first time a profile is read: there was nothing to change.
   */
  observe(input: { organizationId: string; digest: string; at: Date }): Promise<{ version: number; changed: boolean }>;
}
