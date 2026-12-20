/**
 * BAR-39 / BAR-46 (ADR-711 d1, d3): MTB3A's client for the Team service (`barmajiyat-platform/services/team`, contract
 * `openapi.yaml` vendored by hand: consumers never install a service). Service-key calls only: the seed, the mirror and
 * the feed. Person calls (a person's own token plus the key) arrive with the Team screens.
 */
export type TeamRole = 'ADMIN' | 'MEMBER';
export type TeamMemberStatus = 'INVITED' | 'ACTIVE' | 'REMOVED';
export type TeamSource = 'MIRROR' | 'TEAM';
export interface SeedMember { id: string; role: TeamRole; status: TeamMemberStatus }
export interface TeamEvent { seq: number; orgId: string; type: string; actor: string; target: string | null; app: string; at: string; detail?: Record<string, unknown> }

export class TeamClientError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`team service: ${status} ${code}`);
  }
}

export interface TeamClientConfig {
  baseUrl: string;
  /** This app's name in the service's key list (`mtb3a`). */
  app: string;
  /** The raw secret; the service holds only its SHA-256. Never logged. */
  secret: string;
  fetch?: typeof globalThis.fetch;
}

export class TeamClient {
  private readonly fetchImpl: typeof globalThis.fetch;
  constructor(private readonly config: TeamClientConfig) {
    this.fetchImpl = config.fetch ?? globalThis.fetch;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(new URL(path, this.config.baseUrl), {
      method,
      headers: { 'content-type': 'application/json', 'x-service-key': `${this.config.app}.${this.config.secret}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } } & Record<string, unknown>;
    if (!res.ok) throw new TeamClientError(res.status, json.error?.code ?? 'UNKNOWN');
    return json as T;
  }

  /** Idempotent: creates the MIRROR team or refreshes it; never deletes a person the list omits. */
  seed(orgId: string, ownerId: string, members: SeedMember[]): Promise<{ created: boolean; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/seed`, { ownerId, members });
  }

  mirrorMember(orgId: string, id: string, role: TeamRole, status: TeamMemberStatus): Promise<{ changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(id)}`, { role, status });
  }

  setSource(orgId: string, source: TeamSource): Promise<{ source: TeamSource; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/source`, { source });
  }

  /** The whole team, REMOVED rows included. null when the business has no team yet (404). */
  async state(orgId: string): Promise<{ ownerId: string; source: TeamSource; members: SeedMember[] } | null> {
    try {
      return await this.call('GET', `/v1/orgs/${encodeURIComponent(orgId)}/state`);
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 404) return null;
      throw e;
    }
  }

  feed(after: number, limit = 100): Promise<{ events: TeamEvent[]; next: number }> {
    return this.call('GET', `/v1/feed?after=${after}&limit=${limit}`);
  }
}
