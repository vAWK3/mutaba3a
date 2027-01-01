import { createHash, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { partnerBearer, type AppEnv, type PartnerBearerOptions } from '../auth/middleware.js';
import type { PartnerScope } from '../auth/scopes.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { IntegrationProvider, LedgerStore, Organization } from '../repositories/ports.js';
import type { PartnerServiceTokens } from '../routes/partner-provisioning.js';
import { connectedProfile } from './entitlements/read.js';
import { partnerMayHold } from './partner-apps.js';
import { isReviewers, silenceThisCall } from '../reviewers.js';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
const notFound = () => new ApiError('NOT_FOUND', 'Not found');

/** The app's own X-Service-Token, when sent: a wrong one is 401, an app without one configured 503 (as the plain door). */
export function appServiceToken(c: Context<AppEnv>, tokens: PartnerServiceTokens, provider: IntegrationProvider): boolean {
  const given = c.req.header('x-service-token');
  if (given === undefined) return false;
  const expected = tokens[provider];
  if (!expected) throw new ApiError('PARTNER_SERVICE_NOT_CONFIGURED', 'No service token is configured for this partner app on this server');
  if (!timingSafeEqual(digest(given), digest(expected))) throw new ApiError('SERVICE_UNAUTHORIZED', 'Missing or invalid X-Service-Token');
  return true;
}

export interface PartnerDoorOptions {
  /** Beneath every guard: this door is the whole check. */
  store: LedgerStore;
  tokens: PartnerServiceTokens;
  bearer: PartnerBearerOptions;
}

/** The app behind a request on one of its own credentials, never a person. */
export interface PartnerCaller {
  kind: 'service' | 'apiKey' | 'device';
  provider: IntegrationProvider;
  /** The API key's or the device's id; null for the service token. */
  credentialId: string | null;
  organization: Organization;
  /** Whether this credential also holds another scope. */
  holds(scope: PartnerScope): boolean;
}

/** What a route asks of its caller: any one of these scopes, and the words for a person's token. */
export interface PartnerDoorAsk {
  refusal: string;
  anyOf: readonly [PartnerScope, ...PartnerScope[]];
}

/**
 * MUT-1290 (ADR-565 d1), MUT-2431: the door to one connected profile (the ledger, payroll hours). The app's service token opens any profile connected to it; an API key
 * its own profile, in its own app's path; a device the one profile it is paired to. Anything about the profile the caller
 * may not see is the same 404; then the scope (any one of those named), from the key or device itself, or for the service token from the app's set.
 * A person's delegated token is refused: neither is ever a person's (ADR-564 G3, ADR-780).
 */
export async function partnerProfileCaller(c: Context<AppEnv>, options: PartnerDoorOptions, provider: IntegrationProvider, profileId: string, { refusal, anyOf }: PartnerDoorAsk): Promise<PartnerCaller> {
  const service = appServiceToken(c, options.tokens, provider);
  const bearer = await partnerBearer(c, options.bearer);
  if (bearer?.kind === 'delegated') throw new ApiError('PRINCIPAL_NOT_ACCEPTED', refusal);

  let caller: Pick<PartnerCaller, 'kind' | 'credentialId'>;
  let held: readonly string[] | null = null;
  if (bearer?.kind === 'apiKey') {
    const { apiKey, organization } = bearer.auth;
    if (apiKey.provider !== provider || organization.id !== profileId) throw notFound();
    caller = { kind: 'apiKey', credentialId: apiKey.id };
    held = apiKey.scopes;
  } else if (bearer?.kind === 'device') {
    const { device, organization } = bearer.auth;
    if (device.app !== provider || organization.id !== profileId) throw notFound();
    caller = { kind: 'device', credentialId: device.id };
    held = device.scopes;
  } else if (service) caller = { kind: 'service', credentialId: null };
  else throw new ApiError('UNAUTHENTICATED', 'Send the app’s X-Service-Token, an API key or a paired device’s token');

  if (!(await connectedProfile(options.store, provider, profileId))) throw notFound();
  const organization = await options.store.organizations.getById(profileId);
  if (!organization || !isBusinessProfile(organization)) throw notFound();
  // MUT-2860: nothing a partner app does on the store reviewers' business is counted.
  if (isReviewers(organization.id)) silenceThisCall();
  const holds = (scope: PartnerScope) => partnerMayHold(provider, caller.kind, scope) && (held === null || held.includes(scope));
  if (!anyOf.some(holds)) throw new ApiError('INSUFFICIENT_SCOPE', `This operation requires the "${anyOf[0]}" scope`, { required: anyOf[0] });
  return { ...caller, provider, organization, holds };
}
