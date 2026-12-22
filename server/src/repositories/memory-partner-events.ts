import type { IntegrationProvider, IntegrationRecord, PartnerEventRecord, PartnerEventRepository } from './ports.js';

/** MUT-1970 (ADR-557): the business identity's version and the partner outbox in memory, one definition with Postgres'. */
export class MemoryPartnerEvents implements PartnerEventRepository {
  readonly #versions = new Map<string, number>();
  readonly #rows: PartnerEventRecord[] = [];
  #seq = 0;

  /** `integrations` lists every connection the store holds (CONNECTED or not). */
  constructor(private readonly integrations: () => Iterable<IntegrationRecord>) {}

  #connected(integrationId: string): boolean {
    for (const i of this.integrations()) if (i.id === integrationId) return i.status === 'CONNECTED';
    return false;
  }

  /** Moves the version by one and records the change for each CONNECTED app of the profile (as `businessIdentityChanged`). */
  changed(organizationId: string, at: Date): number {
    const version = (this.#versions.get(organizationId) ?? 0) + 1;
    this.#versions.set(organizationId, version);
    for (const i of this.integrations()) {
      if (i.organizationId !== organizationId || i.status !== 'CONNECTED') continue;
      this.#rows.push({ seq: ++this.#seq, provider: i.provider, integrationId: i.id, organizationId, type: 'business_identity.changed', version, entityId: null, createdAt: at, deliveredAt: null });
    }
    return version;
  }

  entityChanged: PartnerEventRepository['entityChanged'] = async (organizationId, type, entityId, version, at) => {
    for (const i of this.integrations()) {
      if (i.organizationId !== organizationId || i.status !== 'CONNECTED' || i.provider !== 'MALAFAT') continue;
      this.#rows.push({ seq: ++this.#seq, provider: i.provider, integrationId: i.id, organizationId, type, version, entityId, createdAt: at, deliveredAt: null });
    }
  };

  businessIdentityVersion: PartnerEventRepository['businessIdentityVersion'] = async (organizationId) => this.#versions.get(organizationId) ?? 0;

  feed: PartnerEventRepository['feed'] = async (provider, { afterSeq, limit, at }) => {
    for (const r of this.#rows) if (r.provider === provider && r.seq <= afterSeq && r.deliveredAt === null) r.deliveredAt = at;
    return this.#rows
      .filter((r) => r.provider === provider && r.seq > afterSeq && this.#connected(r.integrationId))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  };

  laggingConnections: PartnerEventRepository['laggingConnections'] = async (before) => {
    const lagging: Record<IntegrationProvider, Set<string>> = { MALAFAT: new Set(), MTHOOL: new Set(), SONDOK: new Set() };
    for (const r of this.#rows) if (r.deliveredAt === null && r.createdAt < before && this.#connected(r.integrationId)) lagging[r.provider].add(r.integrationId);
    return { MALAFAT: lagging.MALAFAT.size, MTHOOL: lagging.MTHOOL.size, SONDOK: lagging.SONDOK.size };
  };

  /** The purge: the deleted profiles' version and events. */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const id of organizationIds) this.#versions.delete(id);
    for (let i = this.#rows.length - 1; i >= 0; i--) if (organizationIds.has(this.#rows[i]!.organizationId)) this.#rows.splice(i, 1);
  }
}
