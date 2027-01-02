/**
 * BAR-39 / BAR-46 (ADR-711 d1, d3): MTB3A's client for the Team service (`barmajiyat-platform/services/team`; the
 * contract is vendored in `team-openapi.yaml`, BAR-66: consumers never install a service). Service-key calls only: the
 * seed, the mirror, the feed and the by-uid reads (MTB3A never holds the person's Identity token, ADR-719 d1).
 * The types below are written by hand and checked against the vendored YAML by `__tests__/team-contract.test.ts`.
 */
import { z } from 'zod';
import type { SignImageKind } from '../issuing/types.js';

/** The vendored contract this client is written against (`npm run team:check`). */
export const TEAM_CONTRACT_VERSION = '0.33.0';

export type TeamRole = 'ADMIN' | 'MEMBER';
export type TeamMemberStatus = 'INVITED' | 'ACTIVE' | 'REMOVED';
export type TeamSource = 'MIRROR' | 'TEAM';
/** `coOwner` (0.12.0) is read, never sent: left out, the service keeps what the row has. */
export interface SeedMember { id: string; role: TeamRole; status: TeamMemberStatus; coOwner?: true }
/** One row of `/v1/people/{uid}/orgs` (OrgRow): REMOVED is never listed. */
export interface TeamOrgRow { orgId: string; name: string | null; role: TeamRole; status: 'INVITED' | 'ACTIVE'; source: TeamSource; isOwner: boolean }
/** `/v1/orgs/{orgId}/members/{id}` (Membership): REMOVED included. */
export interface TeamMembership { id: string; role: TeamRole; status: TeamMemberStatus; isOwner: boolean; source: TeamSource; cacheTtlSeconds: number; outageGraceSeconds: number; rejoined?: { at: string } | null }
/** `/v1/orgs/{orgId}` (Org, 0.7.0): `home` is the app the business started in. */
/** 0.32.0 (BAR-363): a business's name in each language it has one. */
export interface BusinessNames { ar?: string; en?: string; he?: string }
/** What MTB3A itself last sent; `logo.ref` is the SHA-256 of the file it uploaded. */
export interface SentDetails { names?: BusinessNames; logo?: { ref: string } }
export interface TeamOrg { orgId: string; name: string | null; ownerId: string; source: TeamSource; home: string; apps: string[] }
/**
 * 0.38.0 (BAR-379): what a business kept in the Team service while it had no MTB3A. `brand` (BAR-389) and `images`
 * (BAR-390) are absent from a service before them. `address.country` (BAR-382) is null until the owner chooses it.
 */
export interface TeamBusinessDetails {
  version: string;
  legalName: string | null;
  tradeName: string | null;
  businessType: string | null;
  companyNumber: string | null;
  vatFileNumber: string | null;
  withholdingFileNumber: string | null;
  address: { line1: string; city: string; postalCode: string | null; country: string | null } | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  brand?: { colour: string | null; social: { linkedin: string | null; instagram: string | null; facebook: string | null; x: string | null }; letterhead: { style: string | null; signerName: string | null } } | undefined;
  images?: { signature: { sha256: string } | null; stamp: { sha256: string } | null } | undefined;
}
/** What MTB3A says it saved. `brand` and `images` only to a service that sent them: another refuses a field it doesn't know. */
export interface TeamTaken { version: string; brand?: true; images?: { signature: string | null; stamp: string | null } }
const detail = z.string().trim().nullish().transform((v) => v || null);
const imageRef = z.object({ sha256: z.string().min(1) }).nullish().transform((v) => v ?? null);
const BusinessDetailsSchema = z.object({
  version: z.string().min(1).max(64),
  legalName: detail, tradeName: detail, businessType: detail, companyNumber: detail, vatFileNumber: detail, withholdingFileNumber: detail,
  address: z.object({ line1: z.string().trim(), city: z.string().trim(), postalCode: detail, country: detail }).nullish().transform((v) => v ?? null),
  phone: detail, email: detail, website: detail,
  brand: z.object({ colour: detail, social: z.object({ linkedin: detail, instagram: detail, facebook: detail, x: detail }), letterhead: z.object({ style: detail, signerName: detail }) }).optional(),
  images: z.object({ signature: imageRef, stamp: imageRef }).optional(),
});
/** The contract's limit on a signature or stamp. */
const IMAGE_MAX_BYTES = 256 * 1024;
export interface TeamEvent { seq: number; orgId: string; type: string; actor: string; target: string | null; app: string; at: string; detail?: Record<string, unknown> }

/** BAR-85: the team changes a person can make (the Team service's person routes; `invite` carries an address). */
export type TeamChange =
  | { kind: 'add'; id: string; role: TeamRole; status?: 'INVITED' | 'ACTIVE' | undefined }
  /** MUT-2781: `earlierAccess` is read from Team 0.30.0; an older service ignores it. */
  | { kind: 'invite'; email: string; role: TeamRole; earlierAccess?: 'ASK' | 'KEEP' | 'NEW_ONLY' | undefined }
  | { kind: 'role'; id: string; role: TeamRole }
  | { kind: 'remove'; id: string }
  | { kind: 'approve'; requestId: string }
  | { kind: 'deny'; requestId: string }
  | { kind: 'cancel_invite'; inviteId: string }
  | { kind: 'resend_invite'; inviteId: string };

/** One row of `/v1/me/accountant-invites` (MyAccountantInviteList). `access` names what the office may do in each app. */
export interface TeamAccountantInvite { id: string; orgId: string; access: Record<string, 'READ' | 'WRITE'>; invitedBy: string; expiresAt: string }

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
  /** A call that takes longer is no answer (an outage), never a hung request. */
  timeoutMs?: number;
}

export const TEAM_TIMEOUT_MS = 10_000;
/** The contract's limit on one names request. */
const PROFILES_PER_CALL = 100;

/**
 * 0.6.0: these two 404s mean there is no such membership for MTB3A: access has ended, or never was. Any other 404 (a wrong
 * address, a proxy) says nothing about the person, so it is thrown like an outage.
 */
const ENDED: ReadonlySet<string> = new Set(['ORG_NOT_FOUND', 'NOT_A_MEMBER']);

export class TeamClient {
  private readonly fetchImpl: typeof globalThis.fetch;
  constructor(private readonly config: TeamClientConfig) {
    this.fetchImpl = config.fetch ?? globalThis.fetch;
  }

  private signal(): AbortSignal {
    return AbortSignal.timeout(this.config.timeoutMs ?? TEAM_TIMEOUT_MS);
  }

  private serviceKey(): string {
    return `${this.config.app}.${this.config.secret}`;
  }

  private async call<T>(method: string, path: string, body?: unknown, idToken?: string, actingUid?: string): Promise<T> {
    const file = body instanceof Blob ? body : null;
    const res = await this.fetchImpl(new URL(path, this.config.baseUrl), {
      method,
      headers: { 'content-type': file ? file.type : 'application/json', 'x-service-key': this.serviceKey(), ...(idToken ? { authorization: `Bearer ${idToken}` } : {}), ...(actingUid ? { 'x-acting-uid': actingUid } : {}) },
      signal: this.signal(),
      ...(body === undefined ? {} : { body: file ?? JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } } & Record<string, unknown>;
    if (!res.ok) throw new TeamClientError(res.status, json.error?.code ?? 'UNKNOWN');
    return json as T;
  }

  /** Idempotent: creates the MIRROR team or refreshes it; never deletes a person the list omits. `name`: MUT-2722. */
  seed(orgId: string, ownerId: string, members: SeedMember[], name?: string): Promise<{ created: boolean; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/seed`, { ownerId, members, ...(name === undefined ? {} : { name }) });
  }

  /**
   * MUT-2722: gives a team its business's name. Only for a team that is there: the same call MAKES a missing one, as TEAM with
   * nobody but its owner, and its members would then never be copied. 409 OWNER_MISMATCH when the owner is another id.
   */
  rename(orgId: string, ownerId: string, name: string): Promise<{ created: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}`, { ownerId, name });
  }

  /** 0.32.0 (BAR-363, MUT-2862): replaces MTB3A's names by language; none clears them. */
  async setNames(orgId: string, names: BusinessNames): Promise<void> {
    await this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/details`, { names });
  }

  /** 0.32.0: the business's logo, a PNG or a JPEG of at most 256 KB. 400 LOGO_TYPE, 413 LOGO_TOO_LARGE. */
  async setLogo(orgId: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/logo`, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: contentType }));
  }

  /** 0.33.0: takes away the logo MTB3A sent. */
  async removeLogo(orgId: string): Promise<void> {
    await this.call('DELETE', `/v1/orgs/${encodeURIComponent(orgId)}/logo`);
  }

  mirrorMember(orgId: string, id: string, role: TeamRole, status: TeamMemberStatus): Promise<{ changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(id)}`, { role, status });
  }

  /**
   * 0.16.0 (BAR-241): changes the owner of a MIRROR team, only while its owner is `expectedOwnerId` (409 OWNER_MISMATCH).
   * The new owner becomes a live ADMIN; the old one stays an ADMIN without the owner's protection. Safe to repeat.
   */
  changeOwner(orgId: string, ownerId: string, expectedOwnerId: string): Promise<{ ownerId: string; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/owner`, { ownerId, expectedOwnerId });
  }

  setSource(orgId: string, source: TeamSource): Promise<{ source: TeamSource; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/source`, { source });
  }

  /**
   * The whole team, REMOVED rows included. null when the business has no team yet (404 ORG_NOT_FOUND only: a null is seeded).
   * `name` is null when the team has none, and absent from a service before 0.21.0.
   */
  async state(orgId: string): Promise<{ ownerId: string; source: TeamSource; name?: string | null; members: SeedMember[]; details?: SentDetails } | null> {
    try {
      return await this.call('GET', `/v1/orgs/${encodeURIComponent(orgId)}/state`);
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 404 && e.code === 'ORG_NOT_FOUND') return null;
      throw e;
    }
  }

  /** BAR-131: what a business is. null when there is none MTB3A is connected to. */
  async organization(orgId: string): Promise<TeamOrg | null> {
    try {
      return await this.call('GET', `/v1/orgs/${encodeURIComponent(orgId)}`);
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 404 && e.code === 'ORG_NOT_FOUND') return null;
      throw e;
    }
  }

  /** BAR-131: connects MTB3A to a business that started elsewhere. Its owner only, with their fresh Barmajiyat token, used for this call and never kept. Safe to repeat. */
  connectSelf(orgId: string, idToken: string): Promise<{ apps: string[]; changed: boolean }> {
    return this.call('PUT', `/v1/orgs/${encodeURIComponent(orgId)}/apps/${encodeURIComponent(this.config.app)}`, undefined, idToken);
  }

  /** 0.38.0 (BAR-379): the details kept for a business until MTB3A takes them. null = none are (409 HELD_BY_MTB3A). */
  async businessDetails(orgId: string): Promise<TeamBusinessDetails | null> {
    let body: unknown;
    try {
      body = await this.call('GET', `/v1/orgs/${encodeURIComponent(orgId)}/business-details`);
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 409 && e.code === 'HELD_BY_MTB3A') return null;
      throw e;
    }
    const parsed = BusinessDetailsSchema.safeParse(body);
    // Its message would quote the answer.
    if (!parsed.success) throw new TeamClientError(200, 'UNREADABLE');
    return parsed.data;
  }

  /** BAR-390: a signature or stamp kept there, a PNG. null = there is none by now. */
  async businessDetailsImage(orgId: string, kind: SignImageKind): Promise<Uint8Array | null> {
    const res = await this.fetchImpl(new URL(`/v1/orgs/${encodeURIComponent(orgId)}/business-details/images/${kind}`, this.config.baseUrl), { method: 'GET', headers: { 'x-service-key': this.serviceKey() }, signal: this.signal() });
    if (!res.ok) {
      const code = ((await res.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? 'UNKNOWN';
      if ((res.status === 404 && code === 'NOT_FOUND') || (res.status === 409 && code === 'HELD_BY_MTB3A')) return null;
      throw new TeamClientError(res.status, code);
    }
    if (Number(res.headers.get('content-length') ?? 0) > IMAGE_MAX_BYTES) throw new TeamClientError(200, 'IMAGE_TOO_LARGE');
    return new Uint8Array(await res.arrayBuffer());
  }

  /** BAR-379: MTB3A has saved this version, so Team deletes it. Safe to repeat. False: it changed since (or something wasn't named), and nothing was deleted. */
  async takeBusinessDetails(orgId: string, taken: TeamTaken): Promise<boolean> {
    try {
      await this.call('POST', `/v1/orgs/${encodeURIComponent(orgId)}/business-details/taken`, taken);
      return true;
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 409 && (e.code === 'VERSION_CONFLICT' || e.code === 'NOT_ALL_TAKEN')) return false;
      throw e;
    }
  }

  /** BAR-63: the businesses a person belongs to, by uid (REMOVED excluded). */
  async orgsOf(uid: string): Promise<TeamOrgRow[]> {
    const { orgs } = await this.call<{ orgs: TeamOrgRow[] }>('GET', `/v1/people/${encodeURIComponent(uid)}/orgs`);
    return orgs;
  }

  /** MUT-2892: the accountant invitations waiting for the address in the person's Barmajiyat token, used for this call and never kept. */
  async accountantInvitesOf(idToken: string): Promise<TeamAccountantInvite[]> {
    const { invites } = await this.call<{ invites: TeamAccountantInvite[] }>('GET', '/v1/me/accountant-invites', undefined, idToken);
    return invites;
  }

  /** BAR-63: one person's row in one business, REMOVED included. null when there is none (`ENDED`): stop serving, not an outage. */
  async memberOf(orgId: string, uid: string): Promise<TeamMembership | null> {
    try {
      return await this.call('GET', `/v1/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(uid)}`);
    } catch (e) {
      if (e instanceof TeamClientError && e.status === 404 && ENDED.has(e.code)) return null;
      throw e;
    }
  }

  /** MUT-1893: the names of people as the acting person may see them, by uid; whoever they may not see, or has no name, is left out. */
  async namesOf(actingUid: string, uids: readonly string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let from = 0; from < uids.length; from += PROFILES_PER_CALL) {
      const { profiles } = await this.call<{ profiles: Array<{ uid: string; name: string | null }> }>('POST', '/v1/people/profiles:batch', { uids: uids.slice(from, from + PROFILES_PER_CALL) }, undefined, actingUid);
      for (const { uid, name } of profiles) if (name) names.set(uid, name);
    }
    return names;
  }

  /**
   * BAR-85: a person's team change, made with the person's fresh Identity token AND this app's service key (the Team
   * service's two-key rule). The token is used for this one call and never kept here. 401 CONFIRM_REQUIRED means the
   * token's auth_time is past the window; the caller sends the person to the Barmajiyat page (mode=confirm).
   */
  async personChange(orgId: string, change: TeamChange, idToken: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const o = encodeURIComponent(orgId);
    const req = ((): { method: string; path: string; body?: unknown } => {
      switch (change.kind) {
        case 'add': return { method: 'POST', path: `/v1/orgs/${o}/members`, body: { id: change.id, role: change.role, status: change.status ?? 'ACTIVE' } };
        case 'invite': return { method: 'POST', path: `/v1/orgs/${o}/invites`, body: { email: change.email, role: change.role, earlierAccess: change.earlierAccess ?? 'NEW_ONLY' } };
        case 'role': return { method: 'PATCH', path: `/v1/orgs/${o}/members/${encodeURIComponent(change.id)}`, body: { role: change.role } };
        case 'remove': return { method: 'DELETE', path: `/v1/orgs/${o}/members/${encodeURIComponent(change.id)}` };
        case 'approve': return { method: 'POST', path: `/v1/orgs/${o}/requests/${encodeURIComponent(change.requestId)}/approve` };
        case 'deny': return { method: 'POST', path: `/v1/orgs/${o}/requests/${encodeURIComponent(change.requestId)}/deny` };
        case 'cancel_invite': return { method: 'DELETE', path: `/v1/orgs/${o}/invites/${encodeURIComponent(change.inviteId)}` };
        case 'resend_invite': return { method: 'POST', path: `/v1/orgs/${o}/invites/${encodeURIComponent(change.inviteId)}/resend` };
      }
    })();
    const res = await this.fetchImpl(new URL(req.path, this.config.baseUrl), {
      method: req.method,
      headers: { 'content-type': 'application/json', 'x-service-key': this.serviceKey(), authorization: `Bearer ${idToken}` },
      signal: this.signal(),
      ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
    });
    return { status: res.status, body: ((await res.json().catch(() => ({}))) as Record<string, unknown>) };
  }

  /** BAR-46 G4: accepts a person's invitation by uid, with an address this server has verified is theirs (service key only). */
  acceptInvite(uid: string, inviteId: string, email: string): Promise<{ orgId: string; role: TeamRole; status: 'ACTIVE' }> {
    return this.call('POST', `/v1/people/${encodeURIComponent(uid)}/invites/${encodeURIComponent(inviteId)}/accept`, { email });
  }

  feed(after: number, limit = 100): Promise<{ events: TeamEvent[]; next: number }> {
    return this.call('GET', `/v1/feed?after=${after}&limit=${limit}`);
  }
}
