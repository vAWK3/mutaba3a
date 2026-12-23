import type { AuditEventInput, IntegrationProvider } from '../../repositories/ports.js';
import type { ProfileEntitlementRecord, StoredSource } from './resolve.js';

/** MUT-1751 (ADR-519): the stored entitlements, and the version of each profile's whole answer. */
export interface EntitlementRepository {
  /** Every row of the profile that is not revoked, those that have not started or have run out included. */
  liveRows(organizationId: string): Promise<ProfileEntitlementRecord[]>;
  /**
   * The answer as just read. The same digest as last time keeps the version; another one moves it by one and,
   * MUT-1783, tells every CONNECTED app of the profile (`entitlements.changed`) in the same transaction. The first reading
   * counts as a change: no app has heard of it.
   */
  observe(input: { organizationId: string; digest: string; at: Date }): Promise<{ version: number; changed: boolean }>;
  /**
   * MUT-1782: the source's one standing row for the item. The same terms as the row that stands (limits, end, reference)
   * write nothing and answer it; other terms revoke it and write the new one, audited, in one transaction.
   */
  grant(input: { row: ProfileEntitlementRecord; audit: AuditEventInput[] }): Promise<{ row: ProfileEntitlementRecord; changed: boolean }>;
  /** MUT-1782: revokes the source's standing row for the item, audited with its id. False: none stood. */
  end(input: { organizationId: string; key: string; source: StoredSource; sourceProvider: IntegrationProvider | null; at: Date; audit: (id: string) => AuditEventInput[] }): Promise<boolean>;
}
