import type { LedgerStore } from './repositories/ports.js';

/**
 * MUT-433 (ADR-196): per-user feature flags, granted only by the operator. The names are a closed set in code; the
 * column is plain text, so a new flag is a change here and needs no migration. Every flag is off until granted.
 *
 * `agent_access`: the person may connect their own AI agent over MCP (epic MUT-432). MUT-1158 (Basel, 2026-12-03): with
 *   AGENT_ACCESS_FOR_ALL on, everyone may, without the grant; the grant stays honoured (nobody loses a connection).
 * `agent_access_off` (MUT-1158): a DENY, set by the person's own switch in Settings (PUT /v1/me/agent-access). While held,
 *   no agent connects or calls, grant and AGENT_ACCESS_FOR_ALL notwithstanding. Never named in /v1/me's features.
 * `receipt_reading` was MUT-441's per-person grant for server reading; MUT-659 (Basel, 2026-11-22) reads everyone's
 * receipts while SERVER_OCR is on, so it is no longer a feature (its old grant rows were revoked by migration).
 * `accountant_access`: as an owner, the person may make share links (MUT-577), while SHARE_LINKS is on. Inviting an
 *   accountant needs no grant (MUT-2892, Basel, 2027-01-02: "Yes, every owner"), only ACCOUNTANT_ACCESS; the off row
 *   stops both. /v1/me names `accountant_invites` for that. Listing and revoking need neither; accountants and link visitors neither.
 * `invoicing`: the person's business profiles issue invoices, receipts and credit notes (MUT-568, D1). Checked on the
 *   profile's owner, so co-owners and accountants under a grant see what the owner's flag allows.
 * `partner_program`: the person is an approved partner (MUT-580, epic MUT-579): they have a /join link and the people
 *   who create an account through it are their referrals, while PARTNER_PROGRAM is on.
 * `email_receipts`: the person forwards receipts to receipts@mtb3a.cloud (MUT-1072, epic MUT-1067, launch stage 2), while
 *   EMAIL_RECEIPTS is on. EMAIL_RECEIPTS_ALL_PAID opens it to everyone without the grant (stage 3).
 * `invoice_inbox`: the invoice inbox (MUT-1294, ADR-448 decision 29) opens for the person, while INVOICE_INBOX is on.
 *   INVOICE_INBOX_FOR_ALL opens it to everyone without the grant. Still only on profiles the inbox's gate opens.
 * `invoice_inbox_off` (MUT-1339, override on ADR-448 decision 29): a DENY, not a grant. While the person holds it, the
 *   invoice inbox and its copies address stay closed to them even with INVOICE_INBOX_FOR_ALL on (and the grant). Never
 *   named in /v1/me's features. Existing items stay stored; removing the flag opens everything again.
 * `team_access` (MUT-959, ADR-512): the person's Business profiles may have a team: invite Bookkeepers, Submitters and
 *   partners, change roles, remove members. Checked on the profile's owner (firm.ts `teamFeaturesOn`), so co-owners and
 *   members see what the owner's flag allows. Removing it stops new invites; members already there keep their roles (D6).
 * `trial_cap_90` (MUT-1352/MUT-1354, ADR-469): on a desk customer, the trial their accountant gives may run up to 90
 *   days instead of 60, during the pilot window only. Read on the customer; never named in /v1/me's features.
 * `issuing_foreign_currency` (MUT-667, ADR-544): the person's profiles may issue documents in the jurisdiction pack's
 *   foreign currencies (Israel: USD, EUR, JOD) with their shekel equivalent, and (MUT-1866) at 0% VAT as export. Checked on
 *   the profile's owner, as `invoicing`. Off, the rules list the base currency only and nothing foreign is accepted.
 * `saved_items`, `customer_reminders`, `quote_accept`, `business_papers`, `repeat_documents`, `contact_import`, `list_export`
 *   (epic MUT-2005, shipped dark 2026-12-18): the feature of the same name opens for the person while its server flag
 *   (SAVED_ITEMS, CUSTOMER_REMINDERS, ...) is off; with the flag on, everyone has it and the grant changes nothing.
 *   Resolved by feature-grants.ts (`featureOn` on a signed-in request, `grantedOnProfile` on the owner's public links and
 *   the daily jobs). Named in /v1/me's features, so the portal and the phone show the feature to that person only.
 * `issued_iqr` (MUT-2017, ISSUED_IQR) and `iqr_reader` (MUT-2018, IQR_READER): the same, for what only the server does
 *   (the iQR on the person's newly issued documents; reading an iQR on their profiles' receipts). Never named in /v1/me.
 * `how_to_pay` (MUT-2274, epic MUT-2005): ways to pay on the customer's statement link, before HOW_TO_PAY opens them to
 *   everyone (env flag on OR this grant, feature-grants.ts `grantedOnProfile`). Checked on the profile's owner, so co-owners, staff, accountants and
 *   the public page see what the owner's grant allows.
 * `budget` (epic MUT-1513, ADR-743): budgets (the ✦ More › Budget page, its routes and the Expenses glimpse) before BUDGET
 *   opens them to everyone. Checked on the signed-in person, so an accountant needs their own grant while the flag is off.
 * `portal_nav` (MUT-2540, epic MUT-2445): the portal's sidebar and its places before PORTAL_NAV opens them to everyone.
 *   Only the portal reads it, and no route is behind it.
 * `review_desk` (MUT-2257, epic MUT-2250, ADR-661): the accountant review desk opens for the person while REVIEW_DESK is
 *   off (env flag on OR this grant, feature-grants.ts). Granted with the reviewer role (`users.reviewerAt`), removed with it;
 *   the role, not the flag, decides whose items a person sees. Named in /v1/me's features.
 */
export const FEATURES = ['agent_access', 'agent_access_off', 'accountant_access', 'invoicing', 'partner_program', 'email_receipts', 'invoice_inbox', 'invoice_inbox_off', 'trial_cap_90', 'team_access', 'issuing_foreign_currency', 'saved_items', 'customer_reminders', 'quote_accept', 'business_papers', 'repeat_documents', 'contact_import', 'list_export', 'issued_iqr', 'iqr_reader', 'how_to_pay', 'review_desk', 'budget', 'portal_nav'] as const;
export type Feature = (typeof FEATURES)[number];

export function isFeature(name: string): name is Feature {
  return (FEATURES as readonly string[]).includes(name);
}

// ---- MUT-2621: features are on by default, turned off for one person, and anything left off is remembered ----------

/** Why a feature is off for everyone: who kept it off, since when and why. `decided` ends the 7-day reminders. */
export interface KeptOff {
  by: string;
  /** ISO date. */
  since: string;
  why: string;
  /** ISO date Basel decided to leave it off. */
  decided?: string;
}

/**
 * What a name in FEATURES is. `launch`: a product feature, on for everyone once tested (its server switch), so one
 * that is not must say who kept it off (`keptOff`). `per_person`: given to named people by its nature, never reminded.
 * `deny`: a row that turns something off for a person, not a feature. `paid_add_on`: sold separately, has its own panel
 * (none yet). Only `launch` and `per_person` are listed for the operator.
 */
export type FeatureEntry = { kind: 'launch'; keptOff?: KeptOff } | { kind: 'per_person' } | { kind: 'deny' } | { kind: 'paid_add_on' };

const ON_BY_DEFAULT: FeatureEntry = { kind: 'launch' };
const PER_PERSON: FeatureEntry = { kind: 'per_person' };
/** The three that still need a grant for each person when the rule was made (Basel, 2026-12-25). */
const needsGrant = (ticket: string, what = ''): FeatureEntry => ({ kind: 'launch', keptOff: { by: 'Basel', since: '2026-12-25', why: `${ticket}: ${what}opens per person, by an operator grant` } });

/** Every name in FEATURES, so a new one can't ship without saying what it is. A new feature is ON_BY_DEFAULT. */
export const FEATURE_REGISTRY: Readonly<Record<Feature, FeatureEntry>> = {
  agent_access: ON_BY_DEFAULT,
  agent_access_off: { kind: 'deny' },
  accountant_access: needsGrant('MUT-577', 'PIN share links only, '),
  invoicing: ON_BY_DEFAULT,
  partner_program: PER_PERSON,
  email_receipts: ON_BY_DEFAULT,
  invoice_inbox: ON_BY_DEFAULT,
  invoice_inbox_off: { kind: 'deny' },
  trial_cap_90: PER_PERSON,
  team_access: needsGrant('MUT-959'),
  issuing_foreign_currency: needsGrant('MUT-667'),
  saved_items: ON_BY_DEFAULT,
  customer_reminders: ON_BY_DEFAULT,
  quote_accept: ON_BY_DEFAULT,
  business_papers: ON_BY_DEFAULT,
  repeat_documents: ON_BY_DEFAULT,
  contact_import: ON_BY_DEFAULT,
  list_export: ON_BY_DEFAULT,
  issued_iqr: ON_BY_DEFAULT,
  iqr_reader: ON_BY_DEFAULT,
  how_to_pay: ON_BY_DEFAULT,
  // Given with the accountant reviewer role; the role, not the flag, decides whose items a person sees (MUT-2257).
  review_desk: PER_PERSON,
  budget: ON_BY_DEFAULT,
  portal_nav: ON_BY_DEFAULT,
};

/** The operator's list: never a deny row, never a paid add-on. */
export function isListedEntry(entry: FeatureEntry): boolean {
  return entry.kind === 'launch' || entry.kind === 'per_person';
}

export const LISTED_FEATURES: readonly Feature[] = FEATURES.filter((f) => isListedEntry(FEATURE_REGISTRY[f]));

/** The server switches that open each launch feature to everyone, as this process reads them. */
export type FeatureSwitches = Partial<Record<Feature, boolean>>;

/** On for everyone: what its switch says; a feature with no switch is on unless the registry keeps it off. */
export function openToEveryone(feature: Feature, switches: FeatureSwitches, entry: FeatureEntry = FEATURE_REGISTRY[feature]): boolean {
  if (!isListedEntry(entry)) return false;
  return switches[feature] ?? (entry.kind === 'launch' && entry.keptOff === undefined);
}

/** What the running server says of each feature: its switch, and the ones whose master switch is off (not even a grant opens them). */
export interface FeatureBoard {
  everyone: FeatureSwitches;
  unavailable: ReadonlySet<Feature>;
}

export type FeatureWhy = 'everyone' | 'them' | 'turned_off' | 'turned_off_by_them' | 'not_given' | 'unavailable';

export interface FeatureState {
  feature: Feature;
  on: boolean;
  why: FeatureWhy;
  /** Open to everyone: turning it off for the person is an off row, not the removal of a grant. */
  everyone: boolean;
  since: string | null;
  reason: string | null;
}

/** Each listed feature for one person: whether it is really on, and why. `held` is `activeFor`, `offs` the person's off rows. */
export function featureStates(board: FeatureBoard, held: readonly string[], offs: ReadonlyArray<{ feature: string; by: string; reason: string | null; since: Date }>): FeatureState[] {
  return LISTED_FEATURES.map((feature) => {
    const everyone = openToEveryone(feature, board.everyone);
    const state = (on: boolean, why: FeatureWhy, since: string | null = null, reason: string | null = null): FeatureState => ({ feature, on, why, everyone, since, reason });
    if (isOff(held, feature)) {
      const row = offs.find((o) => o.feature === offKey(feature));
      return state(false, row?.by === SELF_GRANTED_BY ? 'turned_off_by_them' : 'turned_off', row?.since.toISOString() ?? null, row?.reason ?? null);
    }
    if (board.unavailable.has(feature)) return state(false, 'unavailable');
    if (everyone) return state(true, 'everyone');
    return held.includes(feature) ? state(true, 'them') : state(false, 'not_given');
  });
}

/** The row that turns a feature off for one person. `invoice_inbox_off` and `agent_access_off` already had this shape. */
export function offKey(feature: Feature): string {
  return `${feature}_off`;
}

const OFF_SUFFIX = '_off';

/** The feature an `_off` row turns off, or null. */
export function featureOfOffKey(name: string): Feature | null {
  if (!name.endsWith(OFF_SUFFIX)) return null;
  const feature = name.slice(0, -OFF_SUFFIX.length);
  return isFeature(feature) && FEATURE_REGISTRY[feature].kind !== 'deny' ? feature : null;
}

/** The names a grant row may carry and be read back: every feature, and every feature turned off. */
export const GRANT_NAMES: readonly string[] = [...new Set([...FEATURES, ...LISTED_FEATURES.map(offKey)])];

export function isGrantName(name: string): boolean {
  return GRANT_NAMES.includes(name);
}

/** `grantedBy` of the person's own Claude switch: theirs to lift, not the operator's (and an operator's off is not theirs). */
export const SELF_GRANTED_BY = 'self';

/** Turned off for the person, whatever the switch or their grant says. `held` is `features.activeFor`. */
export function isOff(held: readonly string[], feature: Feature): boolean {
  return held.includes(offKey(feature));
}

/** The person holds the grant and nothing turned it off. */
export function holdsFeature(held: readonly string[], feature: Feature): boolean {
  return !isOff(held, feature) && held.includes(feature);
}

/** On for the person: not turned off, and open to everyone or granted to them. */
export function onFor(held: readonly string[], feature: Feature, forEveryone: boolean): boolean {
  return !isOff(held, feature) && (forEveryone || held.includes(feature));
}

/** The person's feature names as a client reads them: without the off rows and without what they turned off. */
export function visibleFeatures(names: readonly string[], held: readonly string[]): string[] {
  const off = new Set(held.flatMap((n) => featureOfOffKey(n) ?? []));
  // Collections rides on Remind (MUT-2322).
  if (off.has('customer_reminders')) off.add('collections' as Feature);
  return names.filter((n) => !off.has(n as Feature) && featureOfOffKey(n) === null);
}

/**
 * Whether the feature is on for the person now, given whether it is open to everyone. Read from the store on every call,
 * never cached, so a change is seen on the very next request.
 */
export async function featureOnFor(store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature, forEveryone: boolean): Promise<boolean> {
  return onFor(await store.features.activeFor(userId), feature, forEveryone);
}

/**
 * Whether the person holds the feature now. Read from the store on every call, never cached, so a revoke is seen on
 * the very next request (MUT-433 D6; MUT-434 enforces it on every MCP call).
 */
export async function hasFeature(store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature): Promise<boolean> {
  return holdsFeature(await store.features.activeFor(userId), feature);
}

/** MUT-2892: every owner may invite an accountant unless the operator turned accountant access off for them. Not share links. */
export function mayInviteAccountant(held: readonly string[]): boolean {
  return !isOff(held, 'accountant_access');
}

export async function canInviteAccountant(store: Pick<LedgerStore, 'features'>, userId: string): Promise<boolean> {
  return mayInviteAccountant(await store.features.activeFor(userId));
}

/**
 * MUT-1158: whether the person may connect an agent and have it call /mcp now: not switched off by them, and either
 * AGENT_ACCESS_FOR_ALL is on or they hold the operator's `agent_access` grant. Read on every call, never cached.
 */
export async function hasAgentAccess(store: Pick<LedgerStore, 'features'>, userId: string, forAll: boolean): Promise<boolean> {
  return agentAccessOf(await store.features.activeFor(userId), forAll);
}

/** The same rule over a feature list already read (`/v1/me`, Get started). */
export function agentAccessOf(features: readonly string[], forAll: boolean): boolean {
  return onFor(features, 'agent_access', forAll);
}

