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
 * `accountant_access`: as an owner, the person may invite an accountant and make share links (MUT-577), while
 *   ACCOUNTANT_ACCESS / SHARE_LINKS are on. Listing and revoking need no feature; accountants and link visitors neither.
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

/**
 * Whether the person holds the feature now. Read from the store on every call, never cached, so a revoke is seen on
 * the very next request (MUT-433 D6; MUT-434 enforces it on every MCP call).
 */
export async function hasFeature(store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature): Promise<boolean> {
  return (await store.features.activeFor(userId)).includes(feature);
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
  return !features.includes('agent_access_off') && (forAll || features.includes('agent_access'));
}

