import { agentAccessOf, holdsFeature } from '../features.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { taxAuthorityPlanOf } from '../issuing/tax-authority-plan.js';
import { confirmedCountryOf, rulesOf } from '../jurisdictions/index.js';
import { ownedOrCoOwnedProfilesOf, ownedProfilesOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { setupMissing } from '../routes/issuing.js';
import { userSubjectKey } from '../usage/subject.js';
import type { GetStartedFacts, IssuingProfileFacts } from './steps.js';

/**
 * MUT-675 (plan D2, D5): reads the facts the steps are derived from, across every profile the person owns. All reads
 * are the person's own (their features, their profiles, their usage, their grants); nothing is written and nothing is
 * logged. An accountant with a grant is answered first and nothing else is read.
 */
export interface GetStartedInput {
  store: LedgerStore;
  userId: string;
  now: Date;
  /** The server's INVOICING_FOR_ALL (ADR-282): `invoicingOn` takes it. */
  invoicingForAll: boolean;
  /** MUT-1158: the server's AGENT_ACCESS_FOR_ALL. Absent = off. */
  agentAccessForAll?: boolean;
  /** The Tax Authority connection's environment; null = this server has none configured. */
  taxEnvironment: string | null;
  /** MUT-2136: the server's CATEGORY_SETUP; the `categories` step shows only with it. Absent = off. */
  categorySetup?: boolean;
}

const NOTHING: Omit<GetStartedFacts, 'accountantWithGrant'> = {
  agentAccess: false,
  accountantAccess: false,
  ownsProfile: false,
  issuingProfiles: [],
  taxAuthorityConfigured: false,
  scanned: false,
  accountantInvited: false,
  claudeConnected: false,
  business: false,
  hasClient: false,
  hasExpense: false,
  categoriesReviewed: null,
};

export async function getStartedFactsOf(input: GetStartedInput): Promise<GetStartedFacts> {
  const { store, userId, now } = input;
  const asAccountant = await store.accountantGrants.listActiveByAccountant(userId);
  if (asAccountant.length > 0) return { ...NOTHING, accountantWithGrant: true };

  const [features, owned, held, firsts, user] = await Promise.all([
    store.features.activeFor(userId),
    ownedProfilesOf(store, userId),
    ownedOrCoOwnedProfilesOf(store, userId),
    store.usage.firstEventsOf([userSubjectKey(userId)], ['SCAN']),
    store.users.getById(userId),
  ]);
  const agentAccess = agentAccessOf(features, input.agentAccessForAll ?? false);
  const accountantAccess = holdsFeature(features, 'accountant_access');

  // MUT-788: the business steps read the person's own business profiles only.
  const businesses = owned.filter((organization) => organization.profileType === 'BUSINESS');
  const business = (user?.businessAt ?? null) !== null || businesses.length > 0;

  const [issuingProfiles, accountantInvited, claudeConnected, hasClient, hasExpense] = await Promise.all([
    issuingProfilesOf(input, owned),
    // The accountant step reads every profile the person may share: co-owned ones and a Malafat firm they're a partner of
    // included, so an invite another owner sent counts.
    accountantAccess ? accountantInviteOn(store, held, now) : false,
    agentAccess ? liveAgentOf(store, userId, now) : false,
    business ? anyClientOn(store, businesses) : false,
    business ? anyExpenseOn(store, businesses) : false,
  ]);

  return {
    accountantWithGrant: false,
    agentAccess,
    accountantAccess,
    ownsProfile: held.length > 0,
    issuingProfiles,
    taxAuthorityConfigured: input.taxEnvironment !== null,
    scanned: firsts.length > 0,
    accountantInvited,
    claudeConnected,
    business,
    hasClient,
    hasExpense,
    categoriesReviewed: input.categorySetup && businesses.length > 0 ? businesses.every((organization) => (organization.categoriesReviewedAt ?? null) !== null) : null,
  };
}

/** MUT-788: a client on any of the person's business profiles (one row is enough). */
async function anyClientOn(store: LedgerStore, businesses: readonly Organization[]): Promise<boolean> {
  const pages = await Promise.all(businesses.map((organization) => store.customers.list(organization.id, {}, { limit: 1, cursor: null })));
  return pages.some((page) => page.items.length > 0);
}

/** MUT-788: an expense on any of the person's business profiles (one row is enough). */
async function anyExpenseOn(store: LedgerStore, businesses: readonly Organization[]): Promise<boolean> {
  const pages = await Promise.all(businesses.map((organization) => store.expenses.list(organization.id, {}, { limit: 1, cursor: null })));
  return pages.some((page) => page.items.length > 0);
}

/** The owned profiles that issue, each with its setup and its Tax Authority connection read as `setupOf` reads them. */
async function issuingProfilesOf(input: GetStartedInput, owned: readonly Organization[]): Promise<IssuingProfileFacts[]> {
  const { store, now } = input;
  // MUT-1296: a profile that issues its invoices in another system isn't asked to set up issuing here.
  const issuesHere = (organization: Organization) => organization.issuesInvoicesElsewhere !== true;
  const eligible = (await Promise.all(owned.filter(issuesHere).map(async (organization) => ((await invoicingOn(store, organization, input.invoicingForAll)) ? organization : null)))).filter((o): o is Organization => o !== null);
  return Promise.all(
    eligible.map(async (organization) => {
      const [issuer, setup, connection, plan, rules, confirmedCountry] = await Promise.all([
        store.issuing.getIssuer(organization.id),
        store.issuing.getSetup(organization.id),
        input.taxEnvironment === null ? null : store.issuing.getTaxConnection(organization.id),
        taxAuthorityPlanOf(store, organization, now),
        rulesOf(store, organization.id),
        confirmedCountryOf(store, organization.id),
      ]);
      const { clearance } = rules;
      const connected = input.taxEnvironment !== null && !!clearance && clearance.statusOf(connection, input.taxEnvironment, now).state === 'connected';
      return { canIssue: setupMissing(issuer, setup, confirmedCountry).length === 0, taxPlanAllowed: plan.allowed && !!clearance, taxConnected: connected && plan.allowed };
    }),
  );
}

/** A pending (not yet expired) or active invite on a profile the person owns or co-owns. */
async function accountantInviteOn(store: LedgerStore, owned: readonly Organization[], now: Date): Promise<boolean> {
  const lists = await Promise.all(owned.map((organization) => store.accountantGrants.listByOrganization(organization.id)));
  return lists.some((grants) => grants.some((g) => g.status === 'ACTIVE' || (g.status === 'PENDING' && g.inviteExpiresAt.getTime() > now.getTime())));
}

/** The person's own AI agent is connected (Malafat's confidential connection is Connected apps', not this). */
async function liveAgentOf(store: LedgerStore, userId: string, now: Date): Promise<boolean> {
  return (await store.oauth.listLiveGrants(userId, now)).some((g) => g.clientKind !== 'CONFIDENTIAL');
}
