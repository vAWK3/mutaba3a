import type { Context, MiddlewareHandler } from 'hono';
import { ApiError } from './errors.js';
import type { AppEnv } from './auth/middleware.js';
import { isOff, onFor, type Feature } from './features.js';
import { profileOwnerOf } from './personal-profile.js';
import type { LedgerStore, Organization } from './repositories/ports.js';

/**
 * Epic MUT-2005 (Basel, 2026-12-18: "ship dark what we didn't QA, and I can turn it on for myself to test"): each of the
 * epic's features is on for a request when its server flag is on, or when the signed-in person holds the operator's
 * grant of the same name (features.ts, granted with PUT /admin/v1/users/{id}/features/{feature}). The same rule as
 * `agent_access` with AGENT_ACCESS_FOR_ALL (agentAccessOf): the flag opens it to everyone, the grant to one person.
 *
 * MUT-2621: an operator can turn a feature off for one person (`<feature>_off`), which wins over the flag.
 *
 * Read lazily, once per request (the grant list is memoised on the context), and only on the routes that ask, so a
 * request that never touches these features never reads the grants. A request without a person (an API key, a public
 * page, a job) is never on by a grant here: the public pages and the jobs ask `grantedOnProfile` (the profile owner's
 * grant) instead, as invoicingOn does.
 */
export const GRANTABLE_FLAGS = {
  saved_items: 'savedItems',
  customer_reminders: 'customerReminders',
  quote_accept: 'quoteAccept',
  business_papers: 'businessPapers',
  repeat_documents: 'repeatDocuments',
  contact_import: 'contactImport',
  list_export: 'listExport',
  // MUT-2017: the iQR on newly issued documents (ISSUED_IQR). Server only: never named in /v1/me.
  issued_iqr: 'issuedIqr',
  // MUT-2274: ways to pay on the statement link (HOW_TO_PAY). Resolved on the profile's owner (`grantedOnProfile`), as the public page is.
  how_to_pay: 'howToPay',
  // MUT-2257 (epic MUT-2250): the accountant review desk (REVIEW_DESK), granted with the reviewer role.
  review_desk: 'reviewDesk',
  // MUT-1515 (epic MUT-1513): budgets (BUDGET).
  budget: 'budget',
  // MUT-2540 (epic MUT-2445): the portal's sidebar (PORTAL_NAV). Named in /v1/me; no route is behind it.
  portal_nav: 'portalNav',
} as const satisfies Partial<Record<Feature, keyof AppEnv['Variables']>>;

export type GrantableFeature = keyof typeof GRANTABLE_FLAGS;

export const GRANTABLE_FEATURES = Object.keys(GRANTABLE_FLAGS) as GrantableFeature[];

/**
 * The grants that change only what the server does (no client reads them), kept out of /v1/me's features. `review_desk`:
 * the clients read `/v1/me.reviewer` instead (MUT-2258).
 */
export const SERVER_ONLY_GRANTS = ['issued_iqr', 'iqr_reader', 'review_desk'] as const;

/** The grants a reader without a request resolves on the profile owner: MUT-2018's iQR reading runs in the read job. */
export type ProfileGrant = GrantableFeature | 'iqr_reader';

const memo = new WeakMap<object, Promise<readonly string[]>>();

/** The signed-in person's grants, read once per request. Empty without a person. */
function grantsOf(c: Context<AppEnv>, store: Pick<LedgerStore, 'features'>): Promise<readonly string[]> {
  const userId = (c.get('identity') as AppEnv['Variables']['identity'] | undefined)?.user.id;
  if (!userId) return Promise.resolve([]);
  let read = memo.get(c);
  if (!read) {
    read = store.features.activeFor(userId);
    memo.set(c, read);
  }
  return read;
}

/**
 * Whether the feature is on for this request: its flag (the app shell's variable), else the signed-in person's grant.
 * `quote_accept` also needs QUOTES on, grant or not (the app shell already folds QUOTES into the flag).
 */
export async function featureOn(c: Context<AppEnv>, store: Pick<LedgerStore, 'features'>, feature: GrantableFeature): Promise<boolean> {
  const flagOn = c.get(GRANTABLE_FLAGS[feature]) === true;
  // MUT-2621: a person's off row wins over the flag, so the grants are read either way.
  const held = await grantsOf(c, store);
  if (isOff(held, feature)) return false;
  if (flagOn) return true;
  if (feature === 'quote_accept' && c.get('quotes') !== true) return false;
  return held.includes(feature);
}

/**
 * For readers without a person (a quote's or a paper's public page, the daily jobs): on when the flag is on, else when
 * the profile's owner holds the grant (the person who made the link or the paper). Never on for a profile without an owner.
 */
export async function grantedOnProfile(store: Pick<LedgerStore, 'features'>, organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId'>, flagOn: boolean, feature: ProfileGrant): Promise<boolean> {
  const owner = profileOwnerOf(organization);
  if (owner === null) return flagOn;
  return onFor(await store.features.activeFor(owner), feature, flagOn);
}

/**
 * A route file's gate before its request validation: 404 while the feature is off for the person (flag and grant), so
 * an off feature answers as if unmounted whatever the body (the pre-authentication `darkLaunches` table can't read a grant).
 */
export function requireFeature(store: Pick<LedgerStore, 'features'>, feature: GrantableFeature): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!(await featureOn(c, store, feature))) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}
