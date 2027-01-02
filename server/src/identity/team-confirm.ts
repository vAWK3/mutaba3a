import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from '../errors.js';
import { TeamClientError, type TeamChange, type TeamClient, type TeamRole } from './team-client.js';
import { FRESH_SIGN_IN_MS, IdentityUnavailable, strengthOf, type IdentityClaims, type IdentityVerifier } from './token.js';

/**
 * BAR-85 (decision A, Basel 2026-12-21; ADR-719 d1): MTB3A's server never holds a person's Identity token, but the
 * Team service's person routes need one that is at most 10 minutes old (BAR-87). So a team change is confirmed on the
 * Barmajiyat page first (`mode=confirm`, BAR-84), and the fresh token comes back to this server once:
 *
 *   start    → the page URL, with a state bound to the session and the pending change (10 minutes, one use)
 *   complete → the token is verified (issuer, audience, SAME uid as the session's linked account, auth_time within
 *              10 minutes, strong when required), the pending change is made at once, and a CONFIRM GRANT is kept for
 *              that session until the token's own 10 minutes are up, so a second change needs no second tap
 *   write    → with a live grant the change goes out (service key + the grant's token); without one it answers
 *              401 reason CONFIRM_REQUIRED and the page URL for this change
 *
 * The grant lives in this process's memory only: never the database, never a log line, never a response. A restart or
 * another instance simply asks for a new confirm (the fail-safe direction); the Team service enforces the same window.
 *
 *   acceptInvite → a person's own invitation (BAR-46 G4). It changes only their own row, so it needs no confirm window:
 *                  their linked uid and their address, which this server verified, go with the service key.
 */
export const CONFIRM_WINDOW_MS = FRESH_SIGN_IN_MS;
const PENDING_TTL_MS = 10 * 60_000;

export interface PendingChange { userId: string; sessionId: string; orgId: string; change: TeamChange; expiresAt: number }
export interface ConfirmGrant { uid: string; token: string; expiresAt: number; strong: 'passkey' | 'second_factor' | 'none' }

/** Where pending changes and grants live. Memory by default; the port is the seam for a shared store if one instance is not enough. */
export interface ConfirmStore {
  putPending(stateDigest: string, p: PendingChange): void;
  /** One use: a state answers once. */
  takePending(stateDigest: string, now: number): PendingChange | null;
  putGrant(sessionId: string, g: ConfirmGrant): void;
  getGrant(sessionId: string, now: number): ConfirmGrant | null;
  dropGrant(sessionId: string): void;
}

export function memoryConfirmStore(): ConfirmStore {
  const pending = new Map<string, PendingChange>();
  const grants = new Map<string, ConfirmGrant>();
  const sweep = (now: number): void => {
    for (const [k, v] of pending) if (v.expiresAt <= now) pending.delete(k);
    for (const [k, v] of grants) if (v.expiresAt <= now) grants.delete(k);
  };
  return {
    putPending: (d, p) => { sweep(p.expiresAt - PENDING_TTL_MS); pending.set(d, p); },
    takePending: (d, now) => { sweep(now); const p = pending.get(d) ?? null; pending.delete(d); return p && p.expiresAt > now ? p : null; },
    putGrant: (s, g) => { grants.set(s, g); },
    getGrant: (s, now) => { const g = grants.get(s) ?? null; if (g && g.expiresAt <= now) { grants.delete(s); return null; } return g; },
    dropGrant: (s) => { grants.delete(s); },
  };
}

export const stateDigest = (state: string): string => createHash('sha256').update(state).digest('hex');

export interface TeamConfirmDeps {
  verifier: IdentityVerifier;
  team: Pick<TeamClient, 'memberOf' | 'personChange' | 'acceptInvite'>;
  /** The Identity uid linked to this MTB3A person, or null when the person has not claimed an Identity account. */
  uidOf(userId: string): Promise<string | null>;
  /** The person's own address when this server has verified it, else null. */
  verifiedEmailOf(userId: string): Promise<string | null>;
  /** Drops a cached membership answer, so an accepted invitation counts at once. */
  forgetMembership?: (orgId: string, uid: string) => Promise<void>;
  /** `https://id.brmajiyat.com`. */
  pageOrigin: string;
  /** The portal's `/identity/return` (an exact entry in the page's allowlist). */
  returnUrl: string;
  /** BAR-51: demand a passkey or a `second_factor` claim. Off until the page can emit the claim for an email code. */
  requireStrong: boolean;
  now: () => Date;
  store?: ConfirmStore;
  random?: () => string;
}

/** MUT-2869: refuses a change the business may not make now; asked once the caller is known to be its team's admin, and again before a confirmed one is made. */
export type ChangeCheck = (orgId: string, change: TeamChange) => Promise<void>;

export type ConfirmResult = { state: 'applied'; status: number; result: Record<string, unknown>; grantExpiresAt: string; method: 'passkey' | 'second_factor' | 'password' };

const UNAUTH = (reason: string, extra: Record<string, unknown> = {}) => new ApiError('UNAUTHENTICATED', 'Confirm this change with your Barmajiyat account', { reason, ...extra });

const INVITE_REFUSALS: Readonly<Record<string, 'NOT_FOUND' | 'ROLE_NOT_PERMITTED' | 'CONFLICT'>> = {
  INVITE_NOT_FOUND: 'NOT_FOUND',
  EMAIL_NOT_VERIFIED: 'ROLE_NOT_PERMITTED',
  INVITE_EMAIL_MISMATCH: 'ROLE_NOT_PERMITTED',
  INVITE_EXPIRED: 'CONFLICT',
  INVITE_NOT_PENDING: 'CONFLICT',
  NOT_AUTHORITATIVE: 'CONFLICT',
};

/** The Team service's own refusals keep their code as the reason; anything else (a wrong key, a proxy, no answer) is an outage. */
function inviteRefusal(e: unknown): ApiError {
  if (e instanceof TeamClientError) {
    if (e.status === 429) return new ApiError('RATE_LIMITED', 'Too many attempts; try again shortly', { reason: e.code });
    const code = Object.hasOwn(INVITE_REFUSALS, e.code) ? INVITE_REFUSALS[e.code] : undefined;
    if (code) return new ApiError(code, 'This invitation cannot be accepted', { reason: e.code });
  }
  return new ApiError('SERVICE_UNAVAILABLE', 'The team service is not answering; try again shortly');
}

export function createTeamConfirm(deps: TeamConfirmDeps) {
  const store = deps.store ?? memoryConfirmStore();
  const random = deps.random ?? (() => randomBytes(24).toString('base64url'));

  const pageUrl = (state: string, locale: 'ar' | 'en' | 'he'): string => {
    const url = new URL('/', deps.pageOrigin);
    url.searchParams.set('app', 'mtb3a');
    url.searchParams.set('return', deps.returnUrl);
    url.searchParams.set('state', state);
    url.searchParams.set('mode', 'confirm');
    url.searchParams.set('locale', locale);
    return url.toString();
  };

  /** The caller must be an ACTIVE ADMIN of a business whose team is authoritative; the Team service enforces it again. */
  async function mayChange(userId: string, orgId: string): Promise<string> {
    const uid = await deps.uidOf(userId);
    if (!uid) throw new ApiError('ROLE_NOT_PERMITTED', 'Connect your Barmajiyat account first', { reason: 'NOT_LINKED' });
    const row = await deps.team.memberOf(orgId, uid);
    if (!row || row.status !== 'ACTIVE' || row.role !== 'ADMIN' || row.source !== 'TEAM') throw new ApiError('ROLE_NOT_PERMITTED', 'Only a team admin can change this team', { reason: 'NOT_TEAM_ADMIN' });
    return uid;
  }

  async function start(i: { userId: string; sessionId: string; orgId: string; change: TeamChange; locale: 'ar' | 'en' | 'he'; check?: ChangeCheck }): Promise<{ url: string; state: string; expiresAt: string }> {
    await mayChange(i.userId, i.orgId);
    await i.check?.(i.orgId, i.change);
    const state = random();
    const expiresAt = deps.now().getTime() + PENDING_TTL_MS;
    store.putPending(stateDigest(state), { userId: i.userId, sessionId: i.sessionId, orgId: i.orgId, change: i.change, expiresAt });
    return { url: pageUrl(state, i.locale), state, expiresAt: new Date(expiresAt).toISOString() };
  }

  async function apply(grant: ConfirmGrant, orgId: string, change: TeamChange): Promise<{ status: number; result: Record<string, unknown> }> {
    const res = await deps.team.personChange(orgId, change, grant.token);
    const code = (res.body.error as { code?: string } | undefined)?.code;
    if (res.status === 401) throw UNAUTH(code === 'CONFIRM_REQUIRED' ? 'CONFIRM_REQUIRED' : 'TOKEN_INVALID');
    if (res.status === 429) throw new ApiError('RATE_LIMITED', 'Too many team changes; try again shortly', { reason: code ?? 'RATE_LIMITED' });
    if (res.status >= 500) throw new ApiError('SERVICE_UNAVAILABLE', 'The team service is not answering; try again shortly');
    if (res.status >= 400) throw new ApiError(res.status === 403 ? 'ROLE_NOT_PERMITTED' : res.status === 404 ? 'NOT_FOUND' : 'CONFLICT', 'The team service refused this change', { reason: code ?? 'UNKNOWN', ...(code === 'EARLIER_ACCESS' ? { beforeRole: (res.body.error as { beforeRole?: unknown }).beforeRole ?? null } : {}) });
    return { status: res.status, result: res.body };
  }

  /** The page's answer. `idToken` is the fresh token; `error` is the page's cancel. A state answers once either way. */
  async function complete(i: { userId: string; sessionId: string; state: string; idToken?: string; error?: 'cancelled' | 'failed'; check?: ChangeCheck }): Promise<ConfirmResult> {
    const now = deps.now();
    const pending = store.takePending(stateDigest(i.state), now.getTime());
    if (!pending || pending.sessionId !== i.sessionId || pending.userId !== i.userId) throw UNAUTH('STATE_INVALID');
    if (i.error || !i.idToken) throw new ApiError('CONFLICT', 'The change was not confirmed', { reason: i.error === 'cancelled' || !i.error ? 'CANCELLED' : 'FAILED' });
    let claims: IdentityClaims | null;
    try {
      claims = await deps.verifier.verify(i.idToken);
    } catch (e) {
      if (!(e instanceof IdentityUnavailable)) throw e;
      // MUT-1753: nothing was checked, so the state is not spent: "try again" can work.
      store.putPending(stateDigest(i.state), pending);
      throw new ApiError('SERVICE_UNAVAILABLE', 'The Barmajiyat sign-in could not be checked; try again shortly');
    }
    if (!claims) throw UNAUTH('TOKEN_INVALID');
    // Same person: the token's uid must be the one this session's MTB3A account is linked to, never another Barmajiyat account.
    const uid = await deps.uidOf(i.userId);
    if (!uid || uid !== claims.uid) throw new ApiError('ROLE_NOT_PERMITTED', 'This is another Barmajiyat account', { reason: 'OTHER_ACCOUNT' });
    const authAt = claims.authTime?.getTime() ?? 0;
    if (authAt === 0 || now.getTime() - authAt > CONFIRM_WINDOW_MS || authAt > now.getTime() + 60_000) throw UNAUTH('CONFIRM_REQUIRED');
    const strong = strengthOf(claims);
    if (deps.requireStrong && strong === 'none') throw new ApiError('ROLE_NOT_PERMITTED', 'A passkey or a second step is needed', { reason: 'STRONG_REQUIRED' });
    const grant: ConfirmGrant = { uid, token: i.idToken, expiresAt: authAt + CONFIRM_WINDOW_MS, strong };
    store.putGrant(i.sessionId, grant);
    await i.check?.(pending.orgId, pending.change);
    let done;
    try {
      done = await apply(grant, pending.orgId, pending.change);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') store.dropGrant(i.sessionId);
      throw e;
    }
    return { state: 'applied', ...done, grantExpiresAt: new Date(grant.expiresAt).toISOString(), method: strong === 'none' ? 'password' : strong };
  }

  /** A change with a live grant goes out; without one the caller gets the page URL for this very change (401 CONFIRM_REQUIRED). */
  async function write(i: { userId: string; sessionId: string; orgId: string; change: TeamChange; locale: 'ar' | 'en' | 'he'; check?: ChangeCheck }): Promise<{ status: number; result: Record<string, unknown> }> {
    const uid = await mayChange(i.userId, i.orgId);
    await i.check?.(i.orgId, i.change);
    const grant = store.getGrant(i.sessionId, deps.now().getTime());
    if (!grant || grant.uid !== uid) {
      const s = await start(i);
      throw UNAUTH('CONFIRM_REQUIRED', { confirmUrl: s.url, windowSeconds: CONFIRM_WINDOW_MS / 1000 });
    }
    try {
      return await apply(grant, i.orgId, i.change);
    } catch (e) {
      // The Team service says the window is over, or (0.5.0) the person's sign-ins were ended since: forget the grant and ask again, with the page URL.
      if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') {
        store.dropGrant(i.sessionId);
        const s = await start(i);
        throw UNAUTH('CONFIRM_REQUIRED', { confirmUrl: s.url, windowSeconds: CONFIRM_WINDOW_MS / 1000 });
      }
      throw e;
    }
  }

  /** Only ever for the signed-in person: the uid and the address are read here, never taken from the request. */
  async function acceptInvite(i: { userId: string; inviteId: string }): Promise<{ orgId: string; role: TeamRole; status: 'ACTIVE' }> {
    const uid = await deps.uidOf(i.userId);
    if (!uid) throw new ApiError('ROLE_NOT_PERMITTED', 'Connect your Barmajiyat account first', { reason: 'NOT_LINKED' });
    const email = await deps.verifiedEmailOf(i.userId);
    if (!email) throw new ApiError('ROLE_NOT_PERMITTED', 'Confirm your email address first', { reason: 'EMAIL_NOT_VERIFIED' });
    let accepted;
    try {
      accepted = await deps.team.acceptInvite(uid, i.inviteId, email);
    } catch (e) {
      throw inviteRefusal(e);
    }
    await deps.forgetMembership?.(accepted.orgId, uid);
    return { orgId: accepted.orgId, role: accepted.role, status: accepted.status };
  }

  return { start, complete, write, acceptInvite, endSession: (sessionId: string) => store.dropGrant(sessionId) };
}

export type TeamConfirm = ReturnType<typeof createTeamConfirm>;
