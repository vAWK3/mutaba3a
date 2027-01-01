import { todayFor } from '../agreements/compose.js';
import { firmRoleOf, roleCell } from '../auth/firm-roles.js';
import { moneyStandingOf } from '../auth/money-rights.js';
import { principalStoreGuard, type StoreGuard } from '../auth/store-guard.js';
import { entitlementsFor, memberProfilesForBillingMany } from '../billing/coverage.js';
import { standingOf } from '../billing/gate.js';
import type { IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { withOwnerTeamAccess } from '../firm.js';
import { readsIssuedDocuments } from '../issuing-profile.js';
import { canIssueOn, isBusinessProfile, isMalafatFirm } from '../personal-profile.js';
import type { LedgerStore, MembershipRole, Organization } from '../repositories/ports.js';
import { type SearchKind, type SearchScope } from './global-search.js';

/**
 * MUT-2546 (ADR-765): what one person's search reads, decided on every request and never from what the request says. A
 * kind is searched on a profile only when its own list would answer there: `kindsOn` says what the profile and the
 * person's role have, and the store guard, per kind, has the last word (`refused`).
 */
export type SearchMethod = SearchKind | 'quoteDrafts';

export interface SearchFlags {
  quotes: boolean;
  cheques: boolean;
  projectsV2: boolean;
  invoicingForAll: boolean;
  malafatFirmIssuing: boolean;
  /** MUT-2856 (MALAFAT_MONEY_RIGHTS): somebody who sees the firm's money finds what a Bookkeeper does. */
  malafatMoneyRights: boolean;
}

export interface SearchedProfile {
  organization: Organization;
  today: IsoDate;
  methods: ReadonlySet<SearchMethod>;
  /** The scope each method is given, already narrowed to the person's own rows where their role says so. */
  scope(method: SearchMethod): SearchScope;
}

/** Past this many businesses a search over all of them reads the first ones by membership. */
export const SEARCH_MAX_PROFILES = 100;

interface ProfileAccessFacts {
  organization: Organization;
  userId: string;
  /** Null: an accountant. */
  membershipRole: MembershipRole | null;
  malafatWrites: boolean;
  guard: StoreGuard;
}

function refused(guard: StoreGuard, method: SearchMethod): boolean {
  try {
    guard.assertCanCall('search', method);
    return false;
  } catch (err) {
    if (err instanceof ApiError) return true;
    throw err;
  }
}

async function kindsOn(store: LedgerStore, facts: ProfileAccessFacts, flags: SearchFlags): Promise<SearchMethod[]> {
  const { organization, userId, membershipRole } = facts;
  const accountant = membershipRole === null;
  const role = firmRoleOf(organization, membershipRole);
  // A submitter works from their own expenses and nothing else (`ownRowsView`).
  if (role && roleCell('expenses', role) === 'own') return ['expenses'];
  if (!isBusinessProfile(organization)) return ['customers', 'expenses', ...(flags.projectsV2 ? (['projects'] as const) : [])];
  const malafat = facts.malafatWrites || isMalafatFirm(organization);
  // As `issuingProfileOf` (routes/issuing.ts): on a Malafat firm the role decides who reads documents.
  const documents =
    (await readsIssuedDocuments(store, organization, { malafatWrites: facts.malafatWrites, invoicingForAll: flags.invoicingForAll, malafatFirmIssuing: flags.malafatFirmIssuing })) &&
    (accountant || !malafat || roleCell('issuing', membershipRole) !== 'none');
  const quotes = documents && flags.quotes;
  const drafts = quotes && !accountant && (malafat || canIssueOn(organization, userId, membershipRole));
  return [
    'customers',
    'suppliers',
    ...(quotes ? (['quotes'] as const) : []),
    ...(drafts ? (['quoteDrafts'] as const) : []),
    ...(documents ? (['documents'] as const) : []),
    'expenses',
    'bills',
    ...(flags.cheques ? (['cheques'] as const) : []),
    ...(flags.projectsV2 ? (['projects'] as const) : []),
    'matters',
  ];
}

export async function searchedProfile(store: LedgerStore, facts: ProfileAccessFacts, flags: SearchFlags, now: Date): Promise<SearchedProfile> {
  const { organization, guard } = facts;
  const methods = new Set((await kindsOn(store, facts, flags)).filter((m) => !refused(guard, m)));
  return {
    organization,
    today: todayFor(organization, now),
    methods,
    scope: (method) => {
      const plain: SearchScope[] = [{ organizationId: organization.id }];
      return ((guard.narrow?.('search', method, [plain])[0] ?? plain) as SearchScope[])[0]!;
    },
  };
}

/**
 * Every business the person is a member of now, each by their role there. The list is their memberships', never the
 * request's. `gated` (BILLING_GATE): a LOCKED one is left out, as its own door would refuse it.
 */
export async function ownBusinesses(store: LedgerStore, userId: string, flags: SearchFlags, now: Date, gated: boolean): Promise<SearchedProfile[]> {
  const members = ((await memberProfilesForBillingMany(store, [userId])).get(userId) ?? []).filter((m) => isBusinessProfile(m.organization)).slice(0, SEARCH_MAX_PROFILES);
  if (members.length === 0) return [];
  const [entitlements, organizations] = await Promise.all([
    gated ? entitlementsFor(store, members, now) : null,
    withOwnerTeamAccess(store, members.map((m) => m.organization)),
  ]);
  const open = members.flatMap((m, i) => {
    const entitlement = entitlements?.get(m.organization.id);
    return entitlements && (!entitlement || standingOf(entitlement.state) === 'locked') ? [] : [{ ...m, organization: organizations[i]! }];
  });
  return Promise.all(
    open.map(({ organization, membership, malafatConnected }) => {
      // As `profileWriterOf` (auth/writability.ts): Malafat writes a connected profile unless its money is MTB3A's.
      const malafatWrites = malafatConnected && !organization.moneyOwnerMtb3aAt;
      const money = moneyStandingOf(membership, { on: flags.malafatMoneyRights, malafatConnected });
      const role = firmRoleOf(organization, money.role);
      const guard = principalStoreGuard('session', malafatWrites ? 'MALAFAT' : null, role ? { role, userId } : null, money.moneyRole);
      return searchedProfile(store, { organization, userId, membershipRole: money.role, malafatWrites, guard }, flags, now);
    }),
  );
}

