import { randomBytes } from 'node:crypto';
import { highWaterLimitsOf } from '../billing/plan-limits-store.js';
import { FREE_PLAN } from '../billing/plans.js';
import type { Logger } from '../logger.js';
import type { AddTeamBusinessInput, AddTeamBusinessResult, LedgerStore } from '../repositories/ports.js';
import { slugify } from '../routes/admin.js';
import { teamName } from '../scripts/team-backfill/plan.js';
import { TeamClientError, type TeamClient, type TeamOrg, type TeamOrgRow } from './team-client.js';
import { carryFailure, type CarryTeamDetails } from './team-details.js';

/**
 * BAR-131 (ADR-832): a business that started in another app (Makhzan first) gets its MTB3A record under the
 * organization's own id, once, when its owner first opens MTB3A or an app's sign-up names it. The Team service says who
 * the owner is, by Barmajiyat uid; nothing is matched by name or email. What is there already is never touched.
 */
/** MTB3A's name in the Team service: a business that started here and is gone was erased, so it is never made again. */
const OURS = 'mtb3a';
const ORG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** MUT-2901: a business exists without MTB3A (BAR-378); only one it is connected to gets a record here. */
const connected = (org: TeamOrg): boolean => org.apps.includes(OURS);

/** Whether MTB3A may make the record of this business for this person. */
export const mayAdd = (org: TeamOrg, uid: string): boolean => org.ownerId === uid && org.source === 'TEAM' && org.home !== OURS && connected(org);

/** The business's name in the Team service, or null. */
export const nameOf = (org: TeamOrg): string | null => teamName(org.name ?? undefined) ?? null;

/** Makes the record of this business; `input` is what the Team service does not know. */
export async function addTeamBusiness(
  store: LedgerStore,
  org: TeamOrg,
  input: Pick<AddTeamBusinessInput, 'ownerUserId' | 'name' | 'defaultCurrency' | 'timezone' | 'freeBusinessCap' | 'connection' | 'requestId' | 'at'>,
): Promise<AddTeamBusinessResult> {
  return store.partnerProfiles.addFromTeam({
    ...input,
    organizationId: org.orgId,
    slug: `${slugify(input.name)}-${randomBytes(3).toString('hex')}`,
    home: org.home,
  });
}

/** The free plan's open businesses at `at`. */
export const freeBusinessCapAt = async (store: LedgerStore, at: Date): Promise<number> => (await highWaterLimitsOf(store, at))[FREE_PLAN].businesses;

export type AddOwnedTeamBusinesses = (userId: string, requestId: string | null) => Promise<void>;

/** The profile list never waits longer than this for it. No write starts after it; the next visit goes on. */
export const ADD_BUSINESSES_BUDGET_MS = 3_000;
/** A business that may not be made here is not asked about again for this long. */
const REFUSED_MS = 10 * 60_000;
/** What may change any minute: a connection just made, an account being closed. */
const REFUSED_BRIEFLY_MS = 60_000;
/** No answer about a business: as long as a failed list waits (`ORGS_FAILED_MS`). */
const NO_ANSWER_MS = 15_000;
const REFUSED_MAX = 5_000;

/** MUT-2898: carries a new business's details within `budgetMs`. Never throws: the owner's next visit finishes it. */
export async function carryWithin(carry: CarryTeamDetails, input: Omit<Parameters<CarryTeamDetails>[0], 'over'>, logger: Pick<Logger, 'warn'>, budgetMs = ADD_BUSINESSES_BUDGET_MS): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  let over = false;
  const carrying = carry({ ...input, over: () => over }).catch((error: unknown) => logger.warn({ organizationId: input.organizationId, error: carryFailure(error) }, NOT_CARRIED));
  await Promise.race([carrying, new Promise<void>((resolve) => { timer = setTimeout(() => { over = true; resolve(); }, budgetMs); })]);
  clearTimeout(timer);
}
const NOT_CARRIED = 'a business’s details in the Team service were not taken; a later visit tries again';

/** The first visit: every business the person owns in the Team service that MTB3A has no record of, then the details (MUT-2898) of those not taken yet. Never throws. */
export function createAddOwnedTeamBusinesses(options: {
  store: LedgerStore;
  client: Pick<TeamClient, 'organization'>;
  orgsOf: (uid: string) => Promise<TeamOrgRow[]>;
  now: () => Date;
  logger: Logger;
  /** null = the details are left where they are. */
  carry: CarryTeamDetails | null;
  budgetMs?: number;
}): AddOwnedTeamBusinesses {
  const { store, client, orgsOf, now, logger, carry, budgetMs = ADD_BUSINESSES_BUDGET_MS } = options;
  const refusedUntil = new Map<string, number>();
  // By person too: what is refused to a former owner is not refused to the new one.
  const refusal = (userId: string, orgId: string) => `${userId} ${orgId}`;
  const refuseOf = (userId: string) => (orgId: string, ms = REFUSED_MS) => {
    if (refusedUntil.size >= REFUSED_MAX) refusedUntil.clear();
    refusedUntil.set(refusal(userId, orgId), now().getTime() + ms);
  };

  async function carryDetails(userId: string, requestId: string | null, orgIds: readonly string[], over: () => boolean): Promise<void> {
    if (!carry || over()) return;
    const pending = await store.businessTeams.pendingDetails(orgIds);
    if (pending.length === 0) return;
    const refuse = refuseOf(userId);
    for (const { id } of (await store.organizations.getByIds(pending)).filter((o) => o.ownerUserId === userId)) {
      try {
        if (over()) return;
        if ((await carry({ organizationId: id, ownerUserId: userId, requestId, over })) !== 'waiting') continue;
        refuse(id);
        logger.warn({ organizationId: id }, 'a business’s details stay in the Team service: they kept changing, or its signature or stamp can’t be used');
      } catch (error) {
        refuse(id, error instanceof TeamClientError && error.status === 404 ? REFUSED_MS : NO_ANSWER_MS);
        logger.warn({ organizationId: id, error: carryFailure(error) }, NOT_CARRIED);
      }
    }
  }

  async function add(userId: string, requestId: string | null, over: () => boolean): Promise<void> {
    const link = await store.barmajiyatIdentities.findByUser(userId);
    if (!link) return;
    const at = now();
    const owned = (await orgsOf(link.uid)).filter((o) => o.isOwner && o.status === 'ACTIVE' && o.source === 'TEAM' && ORG_ID.test(o.orgId) && !((refusedUntil.get(refusal(userId, o.orgId)) ?? 0) > at.getTime()));
    if (owned.length === 0) return;
    await addMissing(userId, link.uid, owned, requestId, at, over);
    await carryDetails(userId, requestId, owned.map((o) => o.orgId), over);
  }

  async function addMissing(userId: string, uid: string, owned: readonly TeamOrgRow[], requestId: string | null, at: Date, over: () => boolean): Promise<void> {
    const refuse = refuseOf(userId);
    const here = new Set((await store.organizations.getByIds(owned.map((o) => o.orgId))).map((o) => o.id));
    const missing = owned.filter((o) => !here.has(o.orgId));
    if (missing.length === 0) return;
    const own = (await store.organizations.listOwnedBy(userId)).find((p) => p.personalOwnerUserId === userId);
    if (!own) return;
    const freeBusinessCap = await freeBusinessCapAt(store, at);
    for (const { orgId } of missing) {
      try {
        if (over()) return;
        const org = await client.organization(orgId);
        if (!org) { refuse(orgId, REFUSED_BRIEFLY_MS); continue; }
        // One with no name yet waits for it: a person's own name is never given to a business.
        const name = nameOf(org);
        // MUT-2901: its owner may connect MTB3A any minute.
        if (!connected(org)) { refuse(orgId, REFUSED_BRIEFLY_MS); continue; }
        if (!mayAdd(org, uid) || !name) { refuse(orgId); continue; }
        if (over()) return;
        const made = await addTeamBusiness(store, org, { ownerUserId: userId, name, defaultCurrency: own.defaultCurrency, timezone: own.timezone, freeBusinessCap, connection: null, requestId, at });
        if (made.kind === 'kept_records') {
          refuse(orgId);
          logger.warn({ organizationId: orgId }, 'a business in the Team service was not added: an erased business left records under its id');
        }
        if (made.kind === 'owner_unavailable') refuse(orgId, REFUSED_BRIEFLY_MS);
      } catch (error) {
        refuse(orgId, NO_ANSWER_MS);
        logger.warn({ organizationId: orgId, error: error instanceof Error ? error.message : String(error) }, 'a business in the Team service was not added; a later visit tries again');
      }
    }
  }

  return async (userId, requestId) => {
    let timer: NodeJS.Timeout | undefined;
    let over = false;
    const adding = add(userId, requestId, () => over).catch((error: unknown) => logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'the person’s businesses in the Team service were not checked'));
    await Promise.race([adding, new Promise<void>((resolve) => { timer = setTimeout(() => { over = true; resolve(); }, budgetMs); })]);
    clearTimeout(timer);
  };
}
