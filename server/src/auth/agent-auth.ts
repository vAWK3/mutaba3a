import type { Context, MiddlewareHandler } from 'hono';
import { closingRefusal, isAccountGone } from '../accounts/closure.js';
import { ApiError } from '../errors.js';
import { linkRequired, owesLink } from './barmajiyat-door.js';
import { hasAgentAccess } from '../features.js';
import { agentAuditFor } from '../oauth/audit.js';
import type { OAuthService } from '../oauth/service.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { AppEnv } from './middleware.js';
import { requestClientIp, type RequestPathSettings } from './sessions.js';
import { agentStoreGuard } from './store-guard.js';
import { delegatedFirm, type DelegatedVia } from './delegation.js';
import type { OAuthGrantRecord } from '../repositories/ports.js';

/** lastUsedAt is written at most once a minute, as sessions are. */
const TOUCH_INTERVAL_MS = 60_000;

export interface AgentAuthOptions {
  /** Null = OAuth not configured: /mcp answers 503 OAUTH_NOT_CONFIGURED. */
  service: OAuthService | null;
  /** The raw store, read the way authenticate() reads sessions. */
  store: LedgerStore;
  /** Per connection (OAuth grant). */
  rateLimiter: RateLimiter;
  /** MUT-435 (review D4): per person, across all their connections, so connecting again doesn't multiply the budget. */
  personRateLimiter: RateLimiter;
  /** MUT-1158 (AGENT_ACCESS_FOR_ALL): no operator grant needed; the person's own switch (`agent_access_off`) still stops it. */
  agentAccessForAll?: boolean;
  /** MUT-2237: failed token lookups per address; once spent, the address is refused before the token table is read. */
  badTokenLimiter: RateLimiter;
  /** MUT-2237: where the caller's address comes from (front door, forwarded-for hops). */
  paths: RequestPathSettings;
}

/** MUT-2237: bad access tokens one address may present per minute before /mcp stops looking them up. Good calls never use it. */
export const BAD_TOKEN_LOOKUPS_PER_MINUTE = 30;

function bearerOf(c: Context): string | null {
  const [scheme, token] = (c.req.header('authorization') ?? '').split(' ', 2);
  return scheme?.toLowerCase() === 'bearer' && token ? token.trim() : null;
}

/**
 * MUT-598: a delegated grant reaches /mcp while delegation is on, its client is confidential and not disabled, and its
 * tenant's firm is CONNECTED with the operator's switch on. Undefined = refused (any of §4.7's revocations).
 */
async function delegatedVia(store: LedgerStore, service: OAuthService, grant: OAuthGrantRecord): Promise<DelegatedVia | undefined> {
  if (!service.delegation || !grant.tenantId) return undefined;
  const client = await store.oauth.findClient(grant.clientId);
  if (client?.kind !== 'CONFIDENTIAL' || client.disabledAt) return undefined;
  const firm = await delegatedFirm(store, grant.tenantId, client.provider);
  return firm ? { clientId: client.id, grantId: grant.id, tenantId: grant.tenantId, organizationId: firm.organizationId, scopes: grant.scopes, provider: firm.provider } : undefined;
}

/**
 * MUT-434 (plan §3.4): authentication for /mcp, every request, uncached, in this order — a well-formed access token on
 * a live grant bound to this resource; an ACTIVE person whose account isn't gone (else the grant is revoked); no
 * closure in progress (AC8); the `agent_access` flag (AC6, read on every call); the rate limit. A missing or bad token
 * gets 401 with the RFC 9728 pointer so an MCP client can start sign-in; policy refusals are 403 with the API's error
 * envelope and no step-up hint (OV8), so a client doesn't loop into re-authorization.
 */
export function authenticateAgent(options: AgentAuthOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const { service } = options;
    if (!service) throw new ApiError('OAUTH_NOT_CONFIGURED', 'Connecting an agent is not available on this server');
    const now = c.get('now')();
    const token = bearerOf(c);
    const metadata = `${service.issuer}/.well-known/oauth-protected-resource/mcp`;
    const challenge = (error?: string) => {
      c.header('WWW-Authenticate', `Bearer resource_metadata="${metadata}", scope="read write"${error ? `, error="${error}"` : ''}`);
      return new ApiError('UNAUTHENTICATED', error ? 'The access token is invalid or has expired' : 'Sign in to MTB3A to connect this agent');
    };
    if (!token) throw challenge();
    // MUT-2237: an address that has presented too many bad tokens is refused before the token table is read, a good
    // token included until its window clears. Only failures use the budget, so a shared address's good calls are free.
    const strikeKey = `mcp-bad-token:${requestClientIp((name) => c.req.header(name), options.paths)}`;
    const standing = options.badTokenLimiter.peek ? await options.badTokenLimiter.peek(strikeKey, now) : { allowed: true, retryAfterSeconds: 0 };
    if (!standing.allowed) {
      c.header('Retry-After', String(standing.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many requests from this address', { retryAfterSeconds: standing.retryAfterSeconds });
    }
    const found = await service.authenticateAccess(token, now);
    if (!found) {
      await options.badTokenLimiter.check(strikeKey, now);
      throw challenge('invalid_token');
    }

    const { grant } = found;
    // MUT-598 (ADR-254 D11, §4.7): Malafat's connector, as the person on one tenant: the same checks as on /v1.
    const via = grant.tenantId ? await delegatedVia(options.store, service, grant) : undefined;
    if (grant.tenantId && !via) throw challenge('invalid_token');
    const user = await options.store.users.getById(grant.userId);
    if (!user || user.status !== 'ACTIVE' || isAccountGone(user.closure, now)) {
      const audit = await agentAuditFor(options.store)({ userId: grant.userId, action: 'user.agent_disconnected', metadata: { reason: 'account_changed' }, actor: { actorType: 'SYSTEM', actorId: null }, requestId: c.get('requestId') });
      await options.store.oauth.revokeGrant({ grantId: grant.id, reason: 'account_changed', at: now, audit });
      throw challenge('invalid_token');
    }
    if (user.closure) throw closingRefusal(user.closure);
    // The agent acts as the person, so it waits for their Barmajiyat account too. The grant is kept.
    if (!via && c.get('barmajiyatDoor')?.required && (await owesLink(options.store, user.id))) throw linkRequired();
    if (!(await hasAgentAccess(options.store, user.id, options.agentAccessForAll ?? false))) {
      throw new ApiError('FEATURE_NOT_ENABLED', 'Connecting an agent is not turned on for this account', { feature: 'agent_access' });
    }

    let decision = await options.rateLimiter.check(`agent:${grant.id}`, now);
    if (decision.allowed) decision = await options.personRateLimiter.check(`agent-user:${user.id}`, now);
    if (!decision.allowed) {
      c.header('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many requests from this agent', { retryAfterSeconds: decision.retryAfterSeconds });
    }
    if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS) await options.store.oauth.touchGrant(grant.id, now);

    c.set('agent', { user, grant, ...(via ? { via } : {}) });
    c.set('storeGuard', agentStoreGuard());
    await next();
  };
}
