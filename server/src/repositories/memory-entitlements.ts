import type { EntitlementRepository } from '../platform/entitlements/records.js';
import type { ProfileEntitlementRecord } from '../platform/entitlements/resolve.js';

/** MUT-1751: the stored entitlements and each profile's version, in memory. */
export class MemoryEntitlements implements EntitlementRepository {
  protected readonly rows = new Map<string, ProfileEntitlementRecord>();
  readonly #versions = new Map<string, { version: number; digest: string }>();

  liveRows: EntitlementRepository['liveRows'] = async (organizationId) => [...this.rows.values()].filter((r) => r.organizationId === organizationId && r.revokedAt === null).map((r) => ({ ...r }));

  observe: EntitlementRepository['observe'] = async ({ organizationId, digest }) => {
    const known = this.#versions.get(organizationId);
    if (known?.digest === digest) return { version: known.version, changed: false };
    const version = (known?.version ?? 0) + 1;
    this.#versions.set(organizationId, { version, digest });
    return { version, changed: known !== undefined };
  };

  /** The purge: the deleted profiles' rows and versions. */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const id of organizationIds) this.#versions.delete(id);
    for (const r of [...this.rows.values()]) if (organizationIds.has(r.organizationId)) this.rows.delete(r.id);
  }
}
