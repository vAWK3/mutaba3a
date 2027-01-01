import { randomBytes } from 'node:crypto';
import { highWaterLimitsOf } from '../billing/plan-limits-store.js';
import { FREE_PLAN } from '../billing/plans.js';
import type { Logger } from '../logger.js';
import type { AddTeamBusinessInput, AddTeamBusinessResult, LedgerStore } from '../repositories/ports.js';
import { slugify } from '../routes/admin.js';
import { teamName } from '../scripts/team-backfill/plan.js';
import type { TeamClient, TeamOrg, TeamOrgRow } from './team-client.js';

/**
 * BAR-131 (ADR-832): a business that started in another app (Makhzan first) gets its MTB3A record under the
 * organization's own id, once, when its owner first opens MTB3A or an app's sign-up names it. The Team service says who
 * the owner is, by Barmajiyat uid; nothing is matched by name or email. What is there already is never touched.
 */
/** MTB3A's name in the Team service: a business that started here and is gone was erased, so it is never made again. */
const OURS = 'mtb3a';
const ORG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether MTB3A may make the record of this business for this person. */
export const mayAdd = (org: TeamOrg, uid: string): boolean => org.ownerId === uid && org.source === 'TEAM' && org.home !== OURS;

/** Makes the record from what the Team service says; `settings` are what it does not know. */
export async function addTeamBusiness(
  store: LedgerStore,
  org: TeamOrg,
  input: Pick<AddTeamBusinessInput, 'ownerUserId' | 'defaultCurrency' | 'timezone' | 'connection' | 'requestId' | 'at'> & { fallbackName: string },
): Promise<AddTeamBusinessResult> {
  const { fallbackName, ...rest } = input;
  const name = teamName(org.name ?? undefined) ?? fallbackName;
  return store.partnerProfiles.addFromTeam({
    ...rest,
    organizationId: org.orgId,
    name,
    slug: `${slugify(name)}-${randomBytes(3).toString('hex')}`,
    freeBusinessCap: (await highWaterLimitsOf(store, input.at))[FREE_PLAN].businesses,
    home: org.home,
  });
}

export type AddOwnedTeamBusinesses = (userId: string, requestId: string | null) => Promise<void>;

/** The profile list never waits longer than this for it; what is still running lands, and the next visit shows it. */
export const ADD_BUSINESSES_BUDGET_MS = 3_000;
/** A business that may not be made here is not asked about again for this long. */
const REFUSED_MS = 10 * 60_000;
const REFUSED_MAX = 5_000;

/** The first visit: every business the person owns in the Team service that MTB3A has no record of. Never throws. */
export function createAddOwnedTeamBusinesses(options: {
  store: LedgerStore;
  client: Pick<TeamClient, 'organization'>;
  orgsOf: (uid: string) => Promise<TeamOrgRow[]>;
  now: () => Date;
  logger: Logger;
  budgetMs?: number;
}): AddOwnedTeamBusinesses {
  const { store, client, orgsOf, now, logger, budgetMs = ADD_BUSINESSES_BUDGET_MS } = options;
  const refusedUntil = new Map<string, number>();
  const refuse = (orgId: string) => {
    if (refusedUntil.size >= REFUSED_MAX) refusedUntil.clear();
    refusedUntil.set(orgId, now().getTime() + REFUSED_MS);
  };

  async function add(userId: string, requestId: string | null): Promise<void> {
    const link = await store.barmajiyatIdentities.findByUser(userId);
    if (!link) return;
    const at = now();
    const owned = (await orgsOf(link.uid)).filter((o) => o.isOwner && o.status === 'ACTIVE' && o.source === 'TEAM' && ORG_ID.test(o.orgId) && !((refusedUntil.get(o.orgId) ?? 0) > at.getTime()));
    if (owned.length === 0) return;
    const here = new Set((await store.organizations.getByIds(owned.map((o) => o.orgId))).map((o) => o.id));
    const missing = owned.filter((o) => !here.has(o.orgId));
    if (missing.length === 0) return;
    const [user, profiles] = await Promise.all([store.users.getById(userId), store.organizations.listOwnedBy(userId)]);
    const own = profiles.find((p) => p.personalOwnerUserId === userId);
    if (!user || !own) return;
    for (const { orgId } of missing) {
      try {
        const org = await client.organization(orgId);
        if (!org || !mayAdd(org, link.uid)) { refuse(orgId); continue; }
        const made = await addTeamBusiness(store, org, { ownerUserId: userId, defaultCurrency: own.defaultCurrency, timezone: own.timezone, connection: null, fallbackName: user.displayName, requestId, at });
        if (made.kind === 'kept_records') {
          refuse(orgId);
          logger.warn({ organizationId: orgId }, 'a business in the Team service was not added: an erased business left documents under its id');
        }
      } catch (error) {
        logger.warn({ organizationId: orgId, error: error instanceof Error ? error.message : String(error) }, 'a business in the Team service was not added; the next visit tries again');
      }
    }
  }

  return async (userId, requestId) => {
    let timer: NodeJS.Timeout | undefined;
    const adding = add(userId, requestId).catch((error: unknown) => logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'the person’s businesses in the Team service were not checked'));
    await Promise.race([adding, new Promise<void>((resolve) => { timer = setTimeout(resolve, budgetMs); })]);
    clearTimeout(timer);
  };
}
