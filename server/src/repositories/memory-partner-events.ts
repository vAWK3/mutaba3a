import { EVENT_PROVIDERS, eventAudience } from '../platform/partner-apps.js';
import type { AuditEventInput, IntegrationProvider, IntegrationRecord, PartnerEventRecord, PartnerEventRepository, PartnerEventType, PushedEventRecord } from './ports.js';

interface Webhook {
  url: string;
  secret: string;
  previousSecret: string | null;
  previousUntil: Date | null;
}

/** MUT-1970 (ADR-557), MUT-1783: the business identity's version and the partner outbox in memory, one definition with Postgres'. */
export class MemoryPartnerEvents implements PartnerEventRepository {
  readonly #versions = new Map<string, number>();
  /** Keyed by `seq`, in its order; a Map so the tenant-isolation walk sees the rows (MUT-2161). */
  readonly #rows = new Map<number, PushedEventRecord>();
  readonly #webhooks = new Map<string, Webhook>();
  #seq = 0;

  /** `integrations` lists every connection the store holds (CONNECTED or not). */
  constructor(
    private readonly integrations: () => Iterable<IntegrationRecord>,
    private readonly audit: (events: AuditEventInput[], at: Date) => void = () => undefined,
  ) {}

  #integration(id: string): IntegrationRecord | undefined {
    for (const i of this.integrations()) if (i.id === id) return i;
    return undefined;
  }

  #connected(integrationId: string): boolean {
    return this.#integration(integrationId)?.status === 'CONNECTED';
  }

  /** One event per CONNECTED app of the profile the type is for (eventAudience), or for the one app named; queued for sending where an address is registered. */
  record(event: { organizationId: string; type: PartnerEventType; version: number; entityId?: string | null; provider?: IntegrationProvider; at: Date }): void {
    for (const i of this.integrations()) {
      if (i.organizationId !== event.organizationId || i.status !== 'CONNECTED' || !eventAudience(event.type).includes(i.provider) || (event.provider && i.provider !== event.provider)) continue;
      const queued = this.#webhooks.has(i.id) ? event.at : null;
      const seq = ++this.#seq;
      this.#rows.set(seq, { seq, provider: i.provider, integrationId: i.id, organizationId: event.organizationId, type: event.type, version: event.version, entityId: event.entityId ?? null, createdAt: event.at, deliveredAt: null, attempts: 0, queuedAt: queued, nextAttemptAt: queued, deadAt: null, lastStatus: null, lastError: null });
    }
  }

  /** Moves the version by one and records the change for each CONNECTED app of the profile (as `businessIdentityChanged`). */
  changed(organizationId: string, at: Date): number {
    const version = (this.#versions.get(organizationId) ?? 0) + 1;
    this.#versions.set(organizationId, version);
    this.record({ organizationId, type: 'business_identity.changed', version, at });
    return version;
  }

  entityChanged: PartnerEventRepository['entityChanged'] = async (organizationId, type, entityId, version, at) => this.record({ organizationId, type, version, entityId, provider: 'MALAFAT', at });

  moneySetupChanged: PartnerEventRepository['moneySetupChanged'] = async (organizationId, at) => this.record({ organizationId, type: 'money_setup.changed', version: Math.floor(at.getTime() / 1000), at });

  businessIdentityVersion: PartnerEventRepository['businessIdentityVersion'] = async (organizationId) => this.#versions.get(organizationId) ?? 0;

  feed: PartnerEventRepository['feed'] = async (provider, { afterSeq, limit, at }) => {
    for (const r of this.#rows.values()) if (r.provider === provider && r.seq <= afterSeq && r.deliveredAt === null) r.deliveredAt = at;
    return [...this.#rows.values()]
      .filter((r) => r.provider === provider && r.seq > afterSeq && this.#connected(r.integrationId))
      .slice(0, limit)
      .map(({ seq, integrationId, organizationId, type, version, entityId, createdAt, deliveredAt }): PartnerEventRecord => ({ seq, provider, integrationId, organizationId, type, version, entityId, createdAt, deliveredAt }));
  };

  laggingConnections: PartnerEventRepository['laggingConnections'] = async (before) => {
    const lagging = new Map(EVENT_PROVIDERS.map((p) => [p, new Set<string>()]));
    for (const r of this.#rows.values()) if (r.deliveredAt === null && r.createdAt < before && !r.type.startsWith('employee.') && this.#connected(r.integrationId)) lagging.get(r.provider)!.add(r.integrationId);
    return Object.fromEntries([...lagging].map(([p, ids]) => [p, ids.size])) as Record<IntegrationProvider, number>;
  };

  connectedProfiles: PartnerEventRepository['connectedProfiles'] = async () => [...new Set([...this.integrations()].filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId))].sort();

  registerWebhook: PartnerEventRepository['registerWebhook'] = async ({ integrationId, url, secret, previousUntil, at, audit }) => {
    const integration = this.#integration(integrationId);
    if (!integration) return { kind: 'not_found' };
    if (integration.status !== 'CONNECTED') return { kind: 'not_connected' };
    const before = this.#webhooks.get(integrationId);
    this.#webhooks.set(integrationId, { url, secret, previousSecret: before?.secret ?? null, previousUntil: before ? previousUntil : null });
    this.audit(audit.map((e) => ({ ...e, organizationId: integration.organizationId })), at);
    return { kind: 'registered', replaced: before !== undefined };
  };

  removeWebhook: PartnerEventRepository['removeWebhook'] = async ({ integrationId, at, audit }) => {
    const integration = this.#integration(integrationId);
    if (!integration) return false;
    if (!this.#webhooks.delete(integrationId)) return true;
    for (const r of this.#rows.values()) if (r.integrationId === integrationId) r.nextAttemptAt = null;
    this.audit(audit.map((e) => ({ ...e, organizationId: integration.organizationId })), at);
    return true;
  };

  claimDue: PartnerEventRepository['claimDue'] = async ({ at, leaseUntil, limit, organizationId }) => {
    for (const r of this.#rows.values()) if (r.nextAttemptAt && !this.#connected(r.integrationId)) Object.assign(r, { deadAt: at, nextAttemptAt: null, lastError: 'disconnected' });
    const due = [...this.#rows.values()].filter((r) => r.nextAttemptAt && r.nextAttemptAt <= at && r.deliveredAt === null && this.#webhooks.has(r.integrationId) && (!organizationId || r.organizationId === organizationId)).slice(0, limit);
    return due.map((r) => {
      Object.assign(r, { attempts: r.attempts + 1, nextAttemptAt: leaseUntil });
      const hook = this.#webhooks.get(r.integrationId)!;
      return { ...r, queuedAt: r.queuedAt ?? r.createdAt, webhookUrl: hook.url, webhookSecret: hook.secret, webhookPreviousSecret: hook.previousSecret, webhookPreviousUntil: hook.previousUntil };
    });
  };

  pushed: PartnerEventRepository['pushed'] = async ({ seq, at, status }) => {
    const row = this.#rows.get(seq);
    if (row) Object.assign(row, { deliveredAt: row.deliveredAt ?? at, nextAttemptAt: null, lastStatus: status, lastError: null });
  };

  pushFailed: PartnerEventRepository['pushFailed'] = async ({ seq, at, status, error, nextAttemptAt }) => {
    const row = this.#rows.get(seq);
    if (row && row.deliveredAt === null && row.nextAttemptAt) Object.assign(row, { lastStatus: status, lastError: error.slice(0, 200), nextAttemptAt, deadAt: nextAttemptAt ? null : at });
  };

  pushList: PartnerEventRepository['pushList'] = async (integrationId, state, limit) =>
    [...this.#rows.values()]
      .filter((r) => r.integrationId === integrationId && r.deliveredAt === null && (state === 'dead' ? r.deadAt !== null : r.nextAttemptAt !== null))
      .sort((a, b) => b.seq - a.seq)
      .slice(0, limit)
      .map((r) => ({ ...r }));

  pushAgain: PartnerEventRepository['pushAgain'] = async ({ integrationId, seq, at }) => {
    const row = [...this.#rows.values()].find((r) => r.seq === seq && r.integrationId === integrationId);
    if (!row) return 'not_found';
    if (row.deliveredAt) return 'delivered';
    if (!this.#webhooks.has(integrationId)) return 'no_webhook';
    Object.assign(row, { attempts: 0, queuedAt: at, nextAttemptAt: at, deadAt: null });
    return 'queued';
  };

  /** The purge: the deleted profiles' version and events. */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const id of organizationIds) this.#versions.delete(id);
    for (const [seq, row] of this.#rows) if (organizationIds.has(row.organizationId)) this.#rows.delete(seq);
  }
}
