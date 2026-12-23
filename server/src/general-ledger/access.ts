import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { officeMayWrite, profileWriterOf } from '../auth/writability.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-1280 (ADR-564 d7; general-ledger.md T13): who reaches the books. An accountant with an ACTIVE grant, under
 * `/v1/clients/{profileId}/ledger`; a firm's Bookkeeper, under `/v1/ledger` on the selected profile. Owners, co-owners,
 * Submitters, org API keys and delegated tokens are 403 LEDGER_ACCOUNTANT_ONLY (G3: owners never see debits or credits).
 * A personal profile is 409 LEDGER_BUSINESS_ONLY.
 */
export interface LedgerActor {
  organization: Organization;
  userId: string;
  as: 'accountant' | 'bookkeeper';
}

const accountantOnly = () => new ApiError('LEDGER_ACCOUNTANT_ONLY', 'Only the accountant or the bookkeeper opens the books');

function assertBusiness(organization: Organization): void {
  if (!isBusinessProfile(organization)) throw new ApiError('LEDGER_BUSINESS_ONLY', 'Only a business profile keeps books');
}

/** A person's own session: never a key, never an app acting for them. */
function assertOwnSession(c: Context<AppEnv>): void {
  const identity = c.get('identity');
  if (!identity || identity.via || c.get('auth')?.kind === 'apiKey') throw accountantOnly();
}

/** `/v1/ledger/*`: the Bookkeeper of the selected profile. */
/** authenticate()'s answer for a key or a delegated token on a ledger route (MUT-1280 AC 7): refused by the ledger's name. */
export function ledgerPrincipalRefusal(endpoint: string | null): ApiError | null {
  return endpoint && /^[A-Z]+ \/v1\/(clients\/:profileId\/)?ledger\//.test(endpoint) ? new ApiError('LEDGER_ACCOUNTANT_ONLY', 'The books are the accountant’s') : null;
}

export function bookkeeperDoor(c: Context<AppEnv>): LedgerActor {
  assertOwnSession(c);
  const auth = c.get('auth');
  if (auth.kind !== 'session') throw accountantOnly();
  assertBusiness(auth.organization);
  if (auth.membershipRole !== 'BOOKKEEPER') throw accountantOnly();
  return { organization: auth.organization, userId: auth.user.id, as: 'bookkeeper' };
}

/** `/v1/clients/{profileId}/ledger/*`: the accountant. No grant is one 404 (402 past the free client books). */
export async function accountantDoor(c: Context<AppEnv>, deps: { store: LedgerStore; baseStore: LedgerStore; plan: AccountantPlanConfig }, profileId: string, need: 'read' | 'write'): Promise<LedgerActor> {
  assertOwnSession(c);
  const userId = c.get('identity').user.id;
  if (await deps.store.memberships.find(userId, profileId)) throw accountantOnly();
  const grant = await clientDoor(deps.store, deps.baseStore, deps.plan, userId, profileId, c.get('now')(), c.get('accountantOffice'));
  const organization = await deps.store.organizations.getById(profileId);
  if (!organization) throw new ApiError('NOT_FOUND', 'Not found');
  assertBusiness(organization);
  if (need === 'write' && !(c.get('accountantWrite') === true && grant.canWrite && officeMayWrite('ledger', await profileWriterOf(deps.store, profileId)))) {
    throw new ApiError('READ_ONLY_PROFILE', 'Your access to this client is read-only', { reason: 'ACCOUNTANT_READ_ONLY' });
  }
  return { organization, userId, as: 'accountant' };
}
