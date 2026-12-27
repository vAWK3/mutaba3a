import type { Context } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { accountantReadOnly } from '../auth/writability.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import { ownsProfile } from '../personal-profile.js';
import type { LedgerStore, Organization, UserRecord } from '../repositories/ports.js';

/**
 * MUT-2398: who may touch an office's requests to a client. The person's live grant on the client, through the office
 * that holds it: another office's requests, a client whose access ended and the client's own owner are all one 404. The
 * asking office is always the grant's, never something the caller names.
 */
export interface RequestActor {
  organization: Organization;
  officeId: string;
  user: UserRecord;
  /** The grant may write in the client's books, and accountants' writing is on. */
  canWrite: boolean;
}

export interface RequestDoorOptions {
  store: LedgerStore;
  plan: AccountantPlanConfig;
}

export async function requestDoor(c: Context<AppEnv>, { store, plan }: RequestDoorOptions, profileId: string, access: 'read' | 'write'): Promise<RequestActor> {
  const { user } = c.get('identity');
  const grant = await clientDoor(store, store, plan, user.id, profileId, c.get('now')(), c.get('accountantOffice'));
  const organization = await store.organizations.getById(profileId);
  if (!organization || !grant.officeOrganizationId) throw new ApiError('NOT_FOUND', 'Not found');
  const canWrite = c.get('accountantWrite') === true && grant.canWrite;
  if (access === 'write' && !canWrite) throw accountantReadOnly();
  return { organization, officeId: grant.officeOrganizationId, user, canWrite };
}

/**
 * Accountants only read business papers. Filing a document the client itself sent for this office's request is the one
 * exception, under its own name: it is checked here, for that document only, and recorded with who did it.
 */
export const FILE_REQUESTED_DOCUMENT = 'business_papers.file_requested_document';
export async function requestFilingDoor(c: Context<AppEnv>, options: RequestDoorOptions, profileId: string): Promise<RequestActor> {
  return requestDoor(c, options, profileId, 'write');
}

/**
 * MUT-2687 (ADR-801): the client's side: an owner or co-owner of the selected profile, a business or their own. For anyone
 * else on it (staff, an accountant of any office) there is no such page: one 404.
 */
export function ownRequestDoor(c: Context<AppEnv>): { organization: Organization; user: UserRecord } {
  const { organization, user, membershipRole } = sessionAuth(c);
  if (!membershipRole || !ownsProfile(organization, user.id, membershipRole)) throw new ApiError('NOT_FOUND', 'Not found');
  return { organization, user };
}
