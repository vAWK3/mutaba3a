import type { AuditEventInput } from './ports.js';
import type { EntitlementRepository } from '../platform/entitlements/records.js';
import { sameTerms, type ProfileEntitlementRecord } from '../platform/entitlements/resolve.js';

/** MUT-1751: the stored entitlements and each profile's version, in memory. */
export class MemoryEntitlements implements EntitlementRepository {
  protected readonly rows = new Map<string, ProfileEntitlementRecord>();
  readonly #versions = new Map<string, { version: number; digest: string }>();

  constructor(
    private readonly audit: (events: AuditEventInput[], at: Date) => void = () => undefined,
    /** MUT-1783: the partner outbox. */
    private readonly outbox: (event: { organizationId: string; type: 'entitlements.changed'; version: number; at: Date }) => void = () => undefined,
  ) {}

  liveRows: EntitlementRepository['liveRows'] = async (organizationId) => [...this.rows.values()].filter((r) => r.organizationId === organizationId && r.revokedAt === null).map((r) => ({ ...r }));

  observe: EntitlementRepository['observe'] = async ({ organizationId, digest, at }) => {
    const known = this.#versions.get(organizationId);
    if (known?.digest === digest) return { version: known.version, changed: false };
    const version = (known?.version ?? 0) + 1;
    this.#versions.set(organizationId, { version, digest });
    this.outbox({ organizationId, type: 'entitlements.changed', version, at });
    return { version, changed: true };
  };

  #standing(row: Pick<ProfileEntitlementRecord, 'organizationId' | 'key' | 'source' | 'sourceProvider'>): ProfileEntitlementRecord | undefined {
    return [...this.rows.values()].find((r) => r.organizationId === row.organizationId && r.key === row.key && r.source === row.source && r.sourceProvider === row.sourceProvider && r.revokedAt === null);
  }

  grant: EntitlementRepository['grant'] = async ({ row, audit }) => {
    const standing = this.#standing(row);
    if (standing && sameTerms(standing, row)) return { row: { ...standing }, changed: false };
    if (standing) standing.revokedAt = row.createdAt;
    this.rows.set(row.id, { ...row });
    this.audit(audit, row.createdAt);
    return { row: { ...row }, changed: true };
  };

  end: EntitlementRepository['end'] = async ({ at, audit, ...row }) => {
    const standing = this.#standing(row);
    if (!standing) return false;
    standing.revokedAt = at;
    this.audit(audit(standing.id), at);
    return true;
  };

  /** The purge: the deleted profiles' rows and versions. */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const id of organizationIds) this.#versions.delete(id);
    for (const r of [...this.rows.values()]) if (organizationIds.has(r.organizationId)) this.rows.delete(r.id);
  }
}
