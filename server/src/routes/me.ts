import { hasUnreadNotifications } from '../notifications/index.js';
import { clientNotices, type ClientNotices, type NotificationContext } from '../notifications/context.js';
import { agentAccessOf, mayInviteAccountant, visibleFeatures } from '../features.js';
import { SERVER_ONLY_GRANTS } from '../feature-grants.js';
import { owedVatDefaultsOf } from '../income/owed-vat.js';
import { coverageEndingOf } from '../billing/coverage-ending.js';
import { unreadFromThreads } from '../accountant-messages/received-from-threads.js';
import { isBusinessProfile, taxIdentityStateOf } from '../tax-identity/service.js';
import { codeIsOwnWayIn } from '../auth/sign-in-code.js';
import { PERSON, PERSON_OR_MALAFAT } from './security.js';
import type { DelegatedVia } from '../auth/delegation.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv, InvoiceInboxDoor } from '../auth/middleware.js';
import { entitlementsWithFactsFor, memberProfilesForBilling, serializeEntitlement } from '../billing/coverage.js';
import type { Entitlement } from '../billing/entitlement.js';
import { ACCOUNTANT_PLAN_OFF, clientBooksSummaryOf, clientCapOf, resolveAccountantPlan, type AccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { personStanding } from '../billing/gate.js';
import { waitsForItsBill, type BusinessCapState } from '../billing/business-cap.js';
import { currentPlanOf, enforcedBusinessCapsOf, FREE_PLAN, PLAN_FEATURES, planOfTier } from '../billing/plans.js';
import type { LimitsTable } from '../billing/plan-limits.js';
import { stockLimitOf } from '../usage/caps.js';
import { billedPerBusiness, businessesWithOwnLine, maySellAnother, ownLinesOf } from '../billing/per-business.js';
import type { UsagePlan } from '../usage/kinds.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { ownerCapForPlan } from '../billing/owner-cap.js';
import { resolveTrialPrompt } from '../billing/trial-prompt.js';
import { passkeyPromptView } from '../auth/passkey-prompt.js';
import { termsAccepted, type CurrentTerms } from '../legal.js';
import { resolveMalafatSuggestions } from '../malafat-suggestions.js';
import { malafatOfficeUrlOf } from '../malafat/office-url.js';
import { mattersViews } from '../matters/view.js';
import { SUPPORTED_CURRENCIES } from '../money.js';
import type { LedgerStore, Organization, OwnerInviteRecord, ProfileOwnerEntry, SecurityAlertRecord, UserRecord } from '../repositories/ports.js';
import { ownerInviteStateOf } from '../co-owner-invites.js';
import { billPagesOf } from '../identity/bill-page.js';
import { canHidePersonal, effectiveDefaultProfileId, isVisibleProfile } from '../profile-visibility.js';
import { DOOR_OFF, doorCovers, owesLink } from '../auth/barmajiyat-door.js';
import { ApiError } from '../errors.js';
import { heldMoneyRight, moneyStandingOf } from '../auth/money-rights.js';
import { takesMoneyRights } from './money-rights.js';
import { memberProfilesOf } from '../personal-profile.js';
import { AccountRolesSchema, ErrorEnvelopeSchema, MeSchema, OwnPhoneSchema, ProfilePreferencesSchema, UpdateProfilePreferencesRequestSchema, SecurityAlertsSeenRequestSchema, SetOwnPhoneRequestSchema, SignupChoiceRequestSchema } from '../schemas.js';
import { invoiceInboxKindAllowed } from '../income-invoices/gate.js';
import { canCoOwn, isYou, ownsProfile, profileOwnerOf } from '../personal-profile.js';
import { customersPayByTransferOf, hostedProfileFor } from '../serializers.js';
import { MAX_OWNED_PROFILES, ownedProfileCap } from './profiles.js';
import { clientBooksOf, withWriteLevel } from '../accountants/grants.js';
import { payrollClientsOf } from '../payroll/access.js';
import { detailsDeadlineOf, withDetailsDeadline } from '../billing-details/deadline.js';
import { countryLayers, jurisdictionViewOf } from '../billing-details/view.js';
import { CORE_LIVE } from '../issuing/jurisdictions.js';
import type { HoursDesk } from '../payroll/hours/desk.js';
import { officeViewOf } from '../accountants/office.js';
import { receiptAiViewFor } from '../receipts/ai/view.js';
import { teamRefusal, withOwnerTeamAccess, withOwnerTeamAccessOne } from '../firm.js';
import { consentStatesOf } from '../consent/view.js';
import { marketingAskDue } from '../prompts/marketing-email-ask.js';
import { applyTeamDecision } from '../identity/team-profiles.js';
import { reviewerOfMe } from '../reviews/me.js';

/** MUT-370 (D9): `buildMe`'s `passkeysAt`: the request's clock where this server offers passkeys, else null. */
export const passkeysClockOf = (c: Context<AppEnv>): Date | null => (c.get('passkeys') ? c.get('now')() : null);

/** GET /v1/me and the person's roles, acting on the person rather than an organization: no X-Mutaba3a-Profile. */
export const ME_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me', 'PATCH /v1/me', 'POST /v1/me/signup-choice', 'PUT /v1/me/phone', 'POST /v1/me/security-alerts/seen']);

/** MUT-787 (ADR-363): the roles `/v1/me` reports, from the person's stored times. A choice is made once either side is recorded. */
export const accountRolesOf = (user: Pick<UserRecord, 'businessAt' | 'accountantAt' | 'privateChosenAt'>) => ({
  business: user.businessAt !== null,
  accountant: user.accountantAt !== null,
  choiceMade: user.businessAt !== null || user.privateChosenAt !== null,
});

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/**
 * The signed-in person and the hosted profiles they may open (MUT-38,
 * hosted-portal.md §4, §6). Split out of routes/sessions.ts (MUT-286) so the
 * portal's local-mode backend can register it without pulling in sign-in,
 * which needs argon2 and never applies there.
 */
export function meRoutes(store: LedgerStore, terms: CurrentTerms | null, billing: boolean): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me',
      tags: ['Sessions'],
      summary: 'The signed-in person and the hosted profiles they may open',
      description: 'MUT-593: under a delegated token (Malafat acting as the person), only the profile its Malafat tenant names, and nothing of the person’s own (no client books, billing standing or operator flag).',
      security: PERSON_OR_MALAFAT,
      responses: {
        200: { description: 'Me', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      const { user, via } = c.get('identity');
      const me = await buildMeFor(c, store, user, terms, billing ? c.get('now')() : null);
      if (!via) return c.json(me, 200);
      const own = delegatedMe(me, via);
      const link = await store.barmajiyatIdentities.findByUser(user.id);
      return c.json(link ? { ...own, user: { ...own.user, barmajiyatId: link.uid } } : own, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me',
      tags: ['Sessions'],
      summary: 'Set the profile logging starts in, and hide or show your Personal profile (MUT-2121)',
      description:
        '`defaultProfileId`: one of your visible profiles (a profile you belong to; your own Personal only while it is shown), or null to clear. `personalHidden`: true hides your own Personal profile from every list, pick, total and count (it stays, with its records and billing; `/v1/me` still lists it so a client can offer Show Personal), false shows it. A key left out is unchanged. ' +
        'Hiding needs another profile you own (409 NO_OTHER_PROFILE) and clears a default that points at Personal. A default that is not yours, or is a hidden Personal, is 422 VALIDATION_FAILED (`details.reason` DEFAULT_NOT_FOUND or DEFAULT_NOT_VISIBLE). ' +
        'Idempotent by construction, so no Idempotency-Key. Writes no audit row: a preference is not an event a firm sees. Not open to a delegated token. Since 1.462.0-mut2121.',
      security: PERSON,
      request: { body: { content: { 'application/json': { schema: UpdateProfilePreferencesRequestSchema } }, required: true } },
      responses: {
        200: { description: 'The two settings now, the default read as /v1/me reads it', content: { 'application/json': { schema: ProfilePreferencesSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        409: errorResponse('NO_OTHER_PROFILE: Personal is the only profile you own'),
        422: errorResponse('VALIDATION_FAILED: an empty body, an unknown key, or a default that is not one of your visible profiles'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const body = c.req.valid('json');
      const entries = await memberProfilesOf(store, user.id);
      const hidden = body.personalHidden ?? user.personalHidden === true;
      if (body.personalHidden === true && !canHidePersonal(user.id, entries)) {
        throw new ApiError('NO_OTHER_PROFILE', 'Personal is the only profile you own; add a business before hiding it');
      }
      const after = { ...user, personalHidden: hidden };
      let defaultProfileId = body.defaultProfileId;
      if (typeof defaultProfileId === 'string') {
        const entry = entries.find(({ organization }) => organization.id === defaultProfileId);
        if (!entry) throw new ApiError('VALIDATION_FAILED', 'Choose one of your profiles', { fields: ['defaultProfileId'], reason: 'DEFAULT_NOT_FOUND' });
        if (!isVisibleProfile(after, entry.organization)) throw new ApiError('VALIDATION_FAILED', 'That profile is hidden; show it first', { fields: ['defaultProfileId'], reason: 'DEFAULT_NOT_VISIBLE' });
      } else if (defaultProfileId === undefined && hidden && user.defaultProfileId && entries.some(({ organization }) => organization.id === user.defaultProfileId && !isVisibleProfile(after, organization))) {
        defaultProfileId = null;
      }
      const updated = (await store.users.setProfilePreferences(user.id, { ...(defaultProfileId !== undefined ? { defaultProfileId } : {}), ...(body.personalHidden !== undefined ? { personalHidden: body.personalHidden } : {}) }, c.get('now')())) ?? after;
      return c.json({ defaultProfileId: effectiveDefaultProfileId(updated, entries), personalHidden: updated.personalHidden === true }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/signup-choice',
      tags: ['Sessions'],
      summary: 'Record the signup choice, business or private, for your account (MUT-787)',
      description:
        'For a client that asks the choice after the account exists (the phone after a phone-first signup). `business` gives the business role when you don’t have it; `private` records the private choice and never takes the business role away. Either way `roles.choiceMade` is true from then on. Idempotent and repeatable, so no Idempotency-Key: the first time of each side is kept, and choosing business after private adds the role. Writes no audit row. Not open to a delegated token.',
      security: PERSON,
      request: { body: { content: { 'application/json': { schema: SignupChoiceRequestSchema } }, required: true } },
      responses: {
        200: { description: 'The account’s roles, as /v1/me now reports them', content: { 'application/json': { schema: AccountRolesSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        422: errorResponse('VALIDATION_FAILED: a choice other than business or private'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const updated = await store.users.recordSignupChoice(user.id, c.req.valid('json').choice, c.get('now')());
      return c.json(accountRolesOf(updated ?? user), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/phone',
      tags: ['Sessions'],
      summary: 'Set or clear your own phone number (MUT-762)',
      description:
        'Optional. An accountant with an active grant on one of your profiles sees it beside your email on their desk; nobody else does. As typed: an optional leading +, digits with spaces, dashes or parentheses, 6 to 20 digits (trimmed). `null` clears it. Idempotent, so no Idempotency-Key; not verified; never logged, never in an audit row or analytics.',
      security: PERSON,
      request: { body: { content: { 'application/json': { schema: SetOwnPhoneRequestSchema } }, required: true } },
      responses: {
        200: { description: 'The phone now', content: { 'application/json': { schema: OwnPhoneSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        422: errorResponse('VALIDATION_FAILED: not a phone number'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const updated = await store.users.setPhone(user.id, c.req.valid('json').phone, c.get('now')());
      return c.json({ phone: (updated ?? user).phone }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/security-alerts/seen',
      tags: ['Sessions'],
      summary: 'Mark your security alerts seen (MUT-1151)',
      description:
        'ADR-420: every unseen alert created at or before `through` (send the newest shown alert’s `at` from GET /v1/me `securityAlerts`) is marked seen and leaves Me. Idempotent, so no Idempotency-Key. Not open to a delegated token.',
      security: PERSON,
      request: { body: { content: { 'application/json': { schema: SecurityAlertsSeenRequestSchema } }, required: true } },
      responses: {
        204: { description: 'Marked seen' },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        422: errorResponse('VALIDATION_FAILED: `through` is not a date-time'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const through = new Date(c.req.valid('json').through);
      // Never past now: an alert that arrives after this call still shows.
      await store.security.markSeen(user.id, through.getTime() > now.getTime() ? now : through, now);
      return c.body(null, 204);
    },
  );

  return app;
}

/**
 * Exported for routes/device-sessions.ts (MUT-64): both sign-in surfaces return the same Me shape.
 * `terms` is null where no terms apply (MUT-324: the portal's signed-out mode). `billingAt` is null there too
 * (MUT-358), and every profile's `billing` is then null; otherwise it is the request's clock. MUT-361:
 * `billingStanding` is the lapse gate's verdict on the person (gate.ts), null wherever the gate is off. MUT-370:
 * `passkeysAt` is the request's clock where this server offers passkeys (null elsewhere, the local mode included);
 * only then is the suggestion read (`user.passkeyPrompt`, else null). MUT-565: with `clients`, `clientBooks` (the
 * cap and the person's Accountant plan, resolved from the same billing read: no query of its own).
 */
export async function buildMe(
  store: LedgerStore,
  user: UserRecord,
  terms: CurrentTerms | null,
  billingAt: Date | null,
  billingGate = false,
  passkeysAt: Date | null = null,
  maxOwnedProfiles = MAX_OWNED_PROFILES,
  accountantAccess = false,
  accountantPlan: AccountantPlanConfig = ACCOUNTANT_PLAN_OFF,
  twoFactorIssuingGate = false,
  invoicingForAll = false,
  receiptAiOn = false,
  partnerProgramOn = false,
  /** MUT-1098 (OWNER_INVITES): list each owned profile's owner invites; off = `ownerInvites: null`. */
  ownerInvitesOn = false,
  /** MUT-992 (PAYROLL): `payroll` in features for a person who owns a business profile or holds an ACTIVE grant. */
  payrollOn = false,
  /** MUT-1060 (BOOKS_CHECK): `booksCheck` in Me; off = absent. */
  booksCheckOn = false,
  /** MUT-1224 (MOMENTS_ENGINE): `moments` in features, so clients use GET /v1/me/moments/next. */
  momentsOn = false,
  /**
   * MUT-509 (INVOICE_INBOX): `invoice_inbox` in features for an owner or co-owner of a profile the inbox opens on;
   * MUT-1294: with 'granted', only while the person holds the operator's `invoice_inbox` grant.
   */
  invoiceInbox: InvoiceInboxDoor = 'off',
  /** MUT-1297 (INVOICE_COPIES): `invoice_copies` in features exactly where `invoice_inbox` is. */
  invoiceCopiesOn = false,
  /** MUT-1240 (SUPPORT_DESK_ENABLED): `support` in features, so clients show Ask for help. */
  supportOn = false,
  /** MUT-1456 (PROJECTS_V2, ADR-475): `projects_v2` in features, so the portal and the phone show projects instead of groups. */
  projectsV2On = false,
  /** MUT-1406 (CLIENT_IDENTITY): `client_identity` in features and each business profile's `taxIdentityState`. */
  clientIdentityOn = false,
  /** MUT-1589 (DOCUMENT_ACTIONS): `document_actions` in features. */
  documentActionsOn = false,
  /** MUT-1606 (BUSINESS_DETAILS, ADR-488): `business_details` in features and each business profile's `customersPayByTransfer`. */
  businessDetailsOn = false,
  /** MUT-1435 (DOCUMENT_SEND): `document_send` in features. */
  documentSendOn = false,
  /** MUT-1489 (REVIEW_INBOX): `review_inbox` in features, so the clients read To review's list and count. */
  reviewInboxOn = false,
  /** MUT-1436 (DOCUMENT_SMS): `document_sms` in features (and only with `document_send`). */
  documentSmsOn = false,
  /** MUT-1443 (CHEQUES, ADR-493): `cheques` in features. */
  chequesOn = false,
  /** MUT-1615 (DOCUMENT_LOOK_V2): `document_look` in features: the picker with a live PDF preview. */
  documentLookOn = false,
  /** MUT-1711 (ADR-508), MUT-1715: on with accountant messages: `accountant_threads` in features, `accountantUnread`, and the unread count from the threads. */
  accountantThreadsOn = false,
  /** MUT-1548 (ACCOUNTANT_OFFICE, ADR-512): `office` in Me, `accountantOffice` on each profile, and the desk lists the office's clients. */
  accountantOfficeOn = false,
  /** MUT-1725 (ACCOUNTANT_WRITE, ADR-512 d5): each client row's `canWrite`. */
  accountantWriteOn = false,
  /** MUT-1800 (SUPPLIER_CREDITS, ADR-529): `supplier_credits` in features. */
  supplierCreditsOn = false,
  /** MUT-1481 (PAYMENT_LINES, ADR-534): `payment_lines` in features. */
  paymentLinesOn = false,
  /** MUT-1662 (WRITE_OFF, ADR-537): `write_off` in features. */
  writeOffOn = true,
  /** MUT-1158 (AGENT_ACCESS_FOR_ALL): `agentAccess.on` is the person's own switch; off = the operator's grant decides. */
  agentAccessForAll = false,
  /** MUT-1853 (TAX_DETAILS_REQUIRED, ADR-541): `tax_details_required` in features: the clients ask for the business customer's number and the profile's tax details before issuing. */
  taxDetailsRequiredOn = false,
  /** MUT-1901 (FORM_101, epic MUT-1884): `form_101` in features, only for a person who gets `payroll`. */
  form101On = false,
  /** MUT-1903 (FORM_101_SIGNER=inApp): `form_101_sign_in_app` beside `form_101` (the review's Accept signs in the app). */
  form101SignInAppOn = false,
  /** MUT-1962 (ONE_BUSINESS_IDENTITY, ADR-554): `one_business_identity` in features: Invoicing reads the business details. */
  oneBusinessIdentityOn = false,
  /** MUT-1988 (SECTION_TOOLS, ADR-562): `section_tools` in features. */
  sectionToolsOn = false,
  /** MUT-2035 (BUSINESS_TERMS, epic MUT-2025, ADR-567): `business_terms` in features. */
  businessTermsOn = false,
  /** MUT-2001 (ACCOUNTANT_REQUESTS, ADR-626): `accountant_requests` in features. */
  accountantRequestsOn = false,
  /** MUT-1975 (QUOTES, ADR-627): `quotes` in features: the clients offer the quote and its convert. */
  quotesOn = false,
  /** MUT-2043 (BUSINESS_HOME, epic MUT-2041, ADR-630): `business_home` in features. */
  businessHomeOn = false,
  /** MUT-2151 (ISSUE_FIRST, ADR-637): `issue_first` in features. */
  issueFirstOn = false,
  /** MUT-2152 (DOCUMENT_FLOW, ADR-637): `document_flow` in features: documents carry their next steps and chain. */
  documentFlowOn = false,
  /** MUT-2143 (DELIVERY_NOTES, ADR-639): `delivery_notes` in features: the clients offer the delivery note and its switch. */
  deliveryNotesOn = false,
  /** MUT-2175 (LINKED_PAPERS, ADR-643): `linked_papers` in features. */
  linkedPapersOn = false,
  /** MUT-2136 (CATEGORY_SETUP, ADR-648): `category_setup` in features. */
  categorySetupOn = false,
  /** MUT-2007 (SAVED_ITEMS): `saved_items` in features. */
  savedItemsOn = false,
  /** MUT-2006 (CUSTOMER_REMINDERS): `customer_reminders` in features. */
  customerRemindersOn = false,
  /** MUT-2010 (QUOTE_ACCEPT): `quote_accept` in features. */
  quoteAcceptOn = false,
  /** MUT-2012 (BUSINESS_PAPERS): `business_papers` in features. */
  businessPapersOn = false,
  /** MUT-2008 (REPEAT_DOCUMENTS): `repeat_documents` in features. */
  repeatDocumentsOn = false,
  /** MUT-2009 (epic MUT-2005) (CONTACT_IMPORT): `contact_import` in features. */
  contactImportOn = false,
  /** MUT-2211 (epic MUT-2005) (LIST_EXPORT): `list_export` in features. */
  listExportOn = false,
  /** MUT-2274 (HOW_TO_PAY): `how_to_pay` in features for everyone; off, the operator's grant still names it. */
  howToPayOn = false,
  /** MUT-2298 (PAGE_LAYOUT): `page_layout` in features. */
  pageLayoutOn = false,
  /** MUT-1322 (WITHHOLDING_TAX, ADR-710): `withholding_tax` in features. */
  withholdingTaxOn = false,
  /** MUT-2322 (COLLECTIONS): `collections` in features, for a person with `customer_reminders`. */
  collectionsOn = false,
  /** MUT-2314 (ONE_PROFILE, ADR-726): `one_profile` in features. */
  oneProfileOn = false,
  /** MUT-2381: the request's time, for the marketing-email ask; null (a caller with no request) leaves the ask out. */
  askAt: Date | null = null,
  /** MUT-1288 (GENERAL_LEDGER): `general_ledger` in features, for an accountant with an active client or a firm's Bookkeeper; never for an owner. */
  generalLedgerOn = false,
  /** MUT-1391 (AGENT_REVIEWS): `agent_reviews` in features: the clients show what the person's Claude sent for review. */
  agentReviewsOn = false,
  /** MUT-1563 (DOCUMENT_INQUIRIES, ADR-747). */
  documentInquiriesOn = false,
  /** MUT-1515 (BUDGET): `budget` in features for everyone; off, the operator's grant still names it. */
  budgetOn = false,
  /** MUT-2449 (PERSONAL_YOU, ADR-750): `personal_you` in features, and `you`. */
  personalYouOn = false,
  /** MUT-2456 (SAVINGS_GOALS, ADR-750): `savings_goals` in features. */
  savingsGoalsOn = false,
  /** MUT-2452 (OWN_WITHDRAWALS, ADR-750): `own_withdrawals` in features. */
  ownWithdrawalsOn = false,
  /** MUT-2540 (PORTAL_NAV): `portal_nav` in features for everyone; off, the operator's grant still names it. */
  portalNavOn = false,
  /** MUT-2510 (PHONE_NAV, ADR-759): `phone_nav` in features. */
  phoneNavOn = false,
  /** MUT-2525 (APPROVAL_NOTICES, ADR-767): `approval_notices` in features. */
  approvalNoticesOn = false,
  /** MUT-2525, MUT-2528: the bell rows this client can word, so they count in its dot. */
  notices: ClientNotices & Pick<NotificationContext, 'clientRequests' | 'answeredRequest'> = { approvalNotices: true, joinNotices: true, takenNotices: true, invoiceNotices: true, moneyNotices: true, hoursNotices: true },
  /** MUT-2462 (YOUR_YEAR, ADR-777): `your_year` in features. */
  yourYearOn = false,
  /** MUT-2622 (MONEY_IN, ADR-796): `money_in` in features. */
  moneyInOn = false,
  /** MUT-2575 (PAYROLL_HOURS): `payroll_hours` in features for whoever opens a client's payroll, and the bell's months. Null = off. */
  hoursDesk: HoursDesk | null = null,
  /** MUT-2420 (CORE_INVOICING, ADR-785): `core_invoicing` in features, and each business's `jurisdiction`. */
  coreInvoicingOn = false,
  /** MUT-2856 (MALAFAT_MONEY_RIGHTS, ADR-841): each profile's access follows the person's money right. */
  moneyRightsOn = false,
) {
  // MUT-361 (review R7): one loader with the lapse gate's standing, its reads batched per tick.
  const loaded = await memberProfilesForBilling(store, user.id);
  // MUT-358: one billing read for all the profiles (billing/coverage.ts), never one per profile. MUT-373 (eng review
  // D1): likewise one owners read for every profile the caller owns; the two are independent, so they run together.
  const ownedIds = loaded.filter(({ organization, membership }) => ownsProfile(organization, user.id, membership.role)).map(({ organization }) => organization.id);
  // MUT-646: which profiles have an issuer logo, one read for all of them (hasLogo on each profile).
  const [billingRead, ownerEntries, logoIds, ownerInviteRows, taxStates, offerSendIds, brandNames] = await Promise.all([
    billingAt ? entitlementsWithFactsFor(store, loaded, billingAt, user.id) : null,
    store.memberships.listOwnersOf(ownedIds),
    store.issuing.logoOrganizationIds(loaded.map(({ organization }) => organization.id)),
    // MUT-1098: one read of the owned profiles' invites, like the owners read.
    ownerInvitesOn ? store.ownerInvites.listFor(ownedIds) : null,
    // MUT-1406: one read of the business profiles' tax identity stamps.
    clientIdentityOn ? store.taxIdentities.statesOf(loaded.filter(({ organization }) => isBusinessProfile(organization)).map(({ organization }) => organization.id)) : null,
    // MUT-1621: one read of the profiles' "offer to email after issuing" settings, only while DOCUMENT_SEND is on.
    documentSendOn ? store.issuing.offerSendOrganizationIds(loaded.map(({ organization }) => organization.id)) : null,
    // MUT-2861: one read of the names the profiles filled in per language.
    store.businessBrand.names(loaded.map(({ organization }) => organization.id)),
  ]);
  const invites = ownerInviteRows ? { rows: ownerInviteRows, at: billingAt ?? new Date() } : null;
  const entitlements = billingRead?.entitlements ?? null;
  // MUT-565: the Accountant plan from the facts just read (no query of its own). Without that read (billing off), the
  // same resolution as the accountant door, so `readable` never disagrees with what opens.
  const planAt = billingAt ?? new Date();
  const plan: AccountantPlan = billingRead
    ? resolveAccountantPlan(user.id, billingRead.facts, planAt)
    : accountantAccess && accountantPlan.on
      ? resolveAccountantPlan(user.id, await store.billing.factsFor({ ownerUserIds: [user.id], organizationIds: [] }), planAt)
      : { state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false };
  // MUT-704: the caller's own plan (over the profiles they created, as personPlanOf) decides how many owners their businesses may have.
  const createdByCaller = entitlements ? loaded.filter(({ organization }) => profileOwnerOf(organization) === user.id).flatMap(({ organization }) => entitlements.get(organization.id) ?? []) : [];
  const ownerCapLimits = entitlements && createdByCaller.length > 0 ? await limitsOf(store, planAt) : null;
  // MUT-2634: as `profileOwnerCap` counts it. A business paid on its own line follows that line; it lifts none of the others.
  const personPays = createdByCaller.filter((e) => e.source !== 'ORGANIZATION');
  const planOwnerCap = ownerCapLimits ? ownerCapForPlan(currentPlanOf(personPays) ?? (personPays.length < createdByCaller.length ? FREE_PLAN : null), store.billing.paidBusinessCaps, ownerCapLimits) : null;
  const lineOwnerCap = (organizationId: string) => {
    const e = entitlements?.get(organizationId);
    return ownerCapLimits && e?.source === 'ORGANIZATION' && e.tier ? ownerCapForPlan(planOfTier(e.tier), store.billing.paidBusinessCaps, ownerCapLimits) : undefined;
  };
  // MUT-1722 (ADR-512 B7): a Malafat-covered profile takes Firm's owner seats, whatever the creator's own plan.
  const malafatOwnerCap = ownerCapLimits ? ownerCapForPlan('malafat', store.billing.paidBusinessCaps, ownerCapLimits) : null;
  // MUT-846: a profile someone else created and the caller co-owns: is its creator's plan ending? One read per creator.
  const creatorsToCheck = [...new Set(loaded.filter(({ organization }) => organization.ownerUserId !== null && organization.ownerUserId !== user.id && canCoOwn(organization)).map(({ organization }) => organization.ownerUserId as string))];
  const coverageByCreator = new Map(await Promise.all(creatorsToCheck.map(async (id) => [id, await coverageEndingOf(store, id, planAt)] as const)));
  // MUT-959: the owners' `team_access`, one read per owner whose flag matters (firm.ts `teamFeaturesOn`).
  const teamOrganizations = new Map((await withOwnerTeamAccess(store, loaded.map(({ organization }) => organization))).map((o) => [o.id, o]));
  // MUT-2028: the VAT choice each profile's Owed opens on (null = not asked), two reads for every profile.
  const owedVatDefaults = await owedVatDefaultsOf(store, loaded.map(({ organization }) => organization), (billingAt ?? new Date()).toISOString().slice(0, 10));
  const hosted = new Map(
    loaded.map(({ organization: row, membership, malafatConnected }) => {
      const organization = teamOrganizations.get(row.id) ?? row;
      const malafatCovers = entitlements?.get(row.id)?.source === 'MALAFAT';
      return [organization.id, hostedProfileFor(organization, malafatConnected ? 'MALAFAT' : null, user.id, membership, ownerEntries, logoIds.has(organization.id), invites, malafatCovers ? malafatOwnerCap : (lineOwnerCap(row.id) ?? planOwnerCap), moneyRightsOn ? moneyStandingOf(membership, { on: true, malafatConnected }) : null, brandNames.get(organization.id))] as const;
    }),
  );
  // MUT-2612: where each profile has Malafat's matters, the connections read once.
  const matters = await mattersViews(
    store,
    loaded.map(({ organization, membership }) => ({ organization, membershipRole: membership.role })),
    planAt,
  );
  // MUT-2611: a Partner of a connected firm may open its Malafat, where the firm's name and currency are changed.
  const partnerFirms = loaded.filter(({ organization, membership, malafatConnected }) => malafatConnected && organization.memberSyncAt !== null && membership.role === 'OWNER');
  const malafatUrls = new Map(
    await Promise.all(
      partnerFirms.map(async ({ organization }) => {
        const connection = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
        // A connection no key bound (provisioning, the operator) is named after the firm, not by Malafat.
        return [organization.id, malafatOfficeUrlOf(connection?.connectedByApiKeyId ? connection.displayName : null)] as const;
      }),
    ),
  );
  // MUT-2420 (ADR-785): what each business's rules offer, in one read.
  const businessIds = loaded.filter(({ organization }) => isBusinessProfile(organization)).map(({ organization }) => organization.id);
  const rulesFacts = coreInvoicingOn ? await store.issuing.rulesFactsOf(businessIds) : null;
  // MUT-2420: read-only past the date for confirming the billing details, as the door has it.
  const shown = entitlements && billingGate ? await withDetailsDeadline(store, entitlements, planAt) : entitlements;
  const profiles = loaded.map(({ organization: row, membership }) => {
    const organization = teamOrganizations.get(row.id) ?? row;
    const entitlement = shown?.get(organization.id);
    const coverage = organization.ownerUserId ? coverageByCreator.get(organization.ownerUserId) : null;
    const malafatUrl = malafatUrls.get(organization.id);
    return {
      ...withOwedVatDefault(hosted.get(organization.id)!, owedVatDefaults.get(organization.id)),
      matters: matters.get(organization.id) ?? null,
      ...(malafatUrl ? { malafatUrl } : {}),
      ...(rulesFacts && isBusinessProfile(organization) ? { jurisdiction: jurisdictionViewOf(rulesFacts.get(organization.id), organization.memberSyncAt === null ? detailsDeadlineOf(store.billingDetails.due, entitlements?.get(organization.id)) : null) } : {}),
      billing: entitlement ? serializeEntitlement(entitlement) : null,
      ...(taxStates && isBusinessProfile(organization) ? { taxIdentityState: taxIdentityStateOf(taxStates.get(organization.id)) } : {}),
      ...(businessDetailsOn ? { customersPayByTransfer: customersPayByTransferOf(organization) } : {}),
      ...(offerSendIds ? { offerSendAfterIssue: offerSendIds.has(organization.id) } : {}),
      ...(coverage && ownsProfile(organization, user.id, membership.role) ? { coverageEnding: { reason: coverage.reason, endsAt: coverage.endsOn.toISOString() } } : {}),
      ...(accountantOfficeOn ? { accountantOffice: organization.accountantOfficeAt != null } : {}),
    };
  });
  // MUT-120: the personal membership is created in the same instant as the firm's, so membership order alone ties on a
  // random id. A stable sort on rank keeps membership order (oldest first) inside each group: firms, then the profiles
  // the caller created (MUT-182), then the caller's personal profile last. The portal opens profiles[0].
  const rank = (p: { isPersonalDefault: boolean; owned: boolean }) => (p.isPersonalDefault ? 2 : p.owned ? 1 : 0);
  profiles.sort((a, b) => rank(a) - rank(b));
  const [ownedProfiles, termsNow, passkeyPrompt, features, clients, passkeyCount, twoFactor, consentAnswers, unreadAccountantMessages, securityAlerts] = await Promise.all([
    store.organizations.countOwnedBy(user.id),
    terms && termsStatus(store, user.id, terms),
    passkeysAt ? store.passkeys.promptOf(user.id) : null,
    store.features.activeFor(user.id),
    // MUT-559: the profiles shared with the person as an accountant; never part of `profiles`. MUT-575: ended ones too,
    // until removed, so the clients show the tab while any row is left. No stat queries here (GET /v1/clients has them).
    accountantAccess ? clientBooksOf(store, user.id, clientCapOf(plan, accountantPlan), undefined, undefined, false, accountantOfficeOn) : null,
    // MUT-596: only when it decides ownSignIn (a password the person never chose, on an account the code doesn't open).
    codeIsOwnWayIn(user) ? 0 : store.passkeys.listByUser(user.id).then((keys) => keys.length),
    // MUT-710 (D8): three small reads by the person's id.
    twoFactorStateOf(store, user.id, twoFactorIssuingGate),
    // MUT-1112 (ADR-386): the person's consents with `ask`, so a client decides on this launch read (one small read).
    store.consents.answersOf(user.id),
    // MUT-981: unread messages from the person's accountants; none while the feature is off.
    // MUT-1711, MUT-1715: from the threads only (one grouped count), with the per-profile counts.
    accountantThreadsOn ? unreadFromThreads(store, user.id) : { total: 0, byProfile: null },
    // MUT-1151 (ADR-420): the newest unseen security alerts (one indexed read).
    store.security.unseenAlerts(user.id, SECURITY_ALERTS_SHOWN),
  ]);
  // MUT-2621: the person's rows, off ones included; what they turned off is taken out of the answer at the end.
  const held = [...features];
  features.splice(0, features.length, ...withInvoicingForAll(held, invoicingForAll));
  const consents = consentStatesOf(consentAnswers);
  // MUT-2381: from the answers just read; costs a query only for a sign-up's no of the last days.
  const marketingAsk = askAt !== null && (await marketingAskDue(store, user.id, consentAnswers, askAt));
  // MUT-992 (ADR-395): payroll opens for the owner of a business profile, and for an accountant with an active client.
  // MUT-2574: and among those clients, one whose payroll they open.
  const ownsBusiness = loaded.some(({ organization, membership }) => organization.personalOwnerUserId === null && ownsProfile(organization, user.id, membership.role));
  const opensClientPayroll = async () => (await payrollClientsOf(store, user.id, (clients?.rows ?? []).filter((row) => row.status === 'active').map((row) => row.profileId), accountantOfficeOn)).length > 0;
  const clientPayroll = payrollOn && (hoursDesk !== null || !ownsBusiness) && (await opensClientPayroll());
  if (payrollOn && !features.includes('payroll') && (ownsBusiness || clientPayroll)) {
    features.push('payroll');
  }
  // MUT-2575 (ADR-780): months of hours are the accountant's; an owner is never told they exist.
  if (hoursDesk !== null && clientPayroll && !features.includes('payroll_hours')) features.push('payroll_hours');
  // MUT-1288 (ADR-564 G3): the books are the accountant's and the Bookkeeper's; an owner is never told they exist.
  if (generalLedgerOn && !features.includes('general_ledger') && (loaded.some(({ membership }) => membership.role === 'BOOKKEEPER') || clients?.rows.some((row) => row.status === 'active'))) features.push('general_ledger');
  // MUT-1901: electronic Form 101 lives inside payroll: the same people, only while FORM_101 is on.
  if (form101On && features.includes('payroll') && !features.includes('form_101')) features.push('form_101');
  if (form101SignInAppOn && features.includes('form_101') && !features.includes('form_101_sign_in_app')) features.push('form_101_sign_in_app');
  // MUT-1224 (ADR-441): the moments engine is on: clients ask the arbiter instead of their own gates.
  if (momentsOn && !features.includes('moments')) features.push('moments');
  // MUT-509 (ADR-448): the invoice inbox, where the person owns or co-owns a profile its gate opens (a Business profile,
  // not a firm or one Malafat syncs). An accountant's client books are not member profiles, so they never count.
  // MUT-1294 (ADR-448 decision 29): the grant alone never names it; it opens the inbox where the switch is 'granted'.
  const inboxGranted = features.includes('invoice_inbox');
  if (inboxGranted) features.splice(features.indexOf('invoice_inbox'), 1);
  // MUT-1339: the operator's deny wins over the switch for everyone; never named to clients.
  const inboxDenied = features.includes('invoice_inbox_off');
  if (inboxDenied) features.splice(features.indexOf('invoice_inbox_off'), 1);
  // MUT-1158: the person's own Claude switch. `agent_access` in features now means "may connect now" (grant or for-all, and
  // not switched off), so older clients that read it keep working; the deny flag is never named.
  const agentOn = agentAccessOf(features, agentAccessForAll);
  const agentView = agentAccessView(agentOn);
  const agentFlags = new Set(['agent_access', 'agent_access_off']);
  const featuresOut = [...features.filter((f) => !agentFlags.has(f)), ...(agentOn ? ['agent_access'] : [])].sort();
  features.splice(0, features.length, ...featuresOut);
  // MUT-1352 (ADR-469): the operator's 90-day trial lift is the accountant's to use, never named to the client.
  if (features.includes('trial_cap_90')) features.splice(features.indexOf('trial_cap_90'), 1);
  const inboxOpen = !inboxDenied && (invoiceInbox === 'all' || (invoiceInbox === 'granted' && inboxGranted));
  if (inboxOpen && loaded.some(({ organization, membership }) => invoiceInboxKindAllowed(organization) && ownsProfile(organization, user.id, membership.role))) {
    features.push('invoice_inbox');
    // MUT-1297 (ADR-458): the copies address opens wherever the inbox does.
    if (invoiceCopiesOn) features.push('invoice_copies');
  }
  // MUT-1240 (ADR-470): the support desk is open to everyone signed in.
  if (supportOn && !features.includes('support')) features.push('support');
  // MUT-1464 (ADR-479): the reply dot's source; one EXISTS, and no query at all while the desk is off.
  const supportUnread = supportOn ? await store.support.hasUnreadReply(user.id) : null;
  // MUT-2083 (ADR-631): the bell's dot; present (true or false) only while BUSINESS_HOME is on. No query at all while it is off.
  const notificationsUnread = businessHomeOn ? await hasUnreadNotifications({ store, userId: user.id, userEmail: user.email, now: billingAt ?? new Date(), accountantRequests: accountantRequestsOn, ...notices, hoursDesk }) : null;
  // MUT-1456 (ADR-475): projects replace expense groups for everyone at once.
  // MUT-1563 (ADR-747): the accountant's questions about a record.
  if (documentInquiriesOn && !features.includes('document_inquiries')) features.push('document_inquiries');
  if (projectsV2On && !features.includes('projects_v2')) features.push('projects_v2');
  // MUT-2470: events (the expense-group routes) answer whatever PROJECTS_V2 says, so clients show them beside projects.
  if (!features.includes('expense_events')) features.push('expense_events');
  if (clientIdentityOn && !features.includes('client_identity')) features.push('client_identity');
  if (documentActionsOn && !features.includes('document_actions')) features.push('document_actions');
  // MUT-1606 (ADR-488): the business's details, for everyone at once.
  if (businessDetailsOn && !features.includes('business_details')) features.push('business_details');
  if (documentSendOn && !features.includes('document_send')) features.push('document_send');
  if (documentSendOn && documentSmsOn && !features.includes('document_sms')) features.push('document_sms');
  // MUT-1489: To review, one list and one count over every intake source.
  if (reviewInboxOn && !features.includes('review_inbox')) features.push('review_inbox');
  if (agentReviewsOn && !features.includes('agent_reviews')) features.push('agent_reviews');
  // MUT-1443 (ADR-493): cheques received and paid with, for everyone at once.
  if (chequesOn && !features.includes('cheques')) features.push('cheques');
  // MUT-1800 (ADR-529): supplier credits, for everyone at once; the portal shows its apply UI only with it.
  if (supplierCreditsOn && !features.includes('supplier_credits')) features.push('supplier_credits');
  // MUT-1662 (ADR-537): Won't be paid, for everyone at once; the portal and the phone show their write-off surfaces only with it.
  if (writeOffOn && !features.includes('write_off')) features.push('write_off');
  // MUT-1481 (ADR-534): several payment lines on a receipt, for everyone at once.
  if (paymentLinesOn && !features.includes('payment_lines')) features.push('payment_lines');
  // MUT-1853 (ADR-541): tax details required, for everyone at once (after the phone build that reads it is live).
  if (taxDetailsRequiredOn && !features.includes('tax_details_required')) features.push('tax_details_required');
  if (sectionToolsOn && !features.includes('section_tools')) features.push('section_tools');
  // MUT-2014: GET /v1/bills searches (q, amount, count=only); the phone's Expenses search asks it for open bills only when named.
  if (sectionToolsOn && !features.includes('bill_search')) features.push('bill_search');
  if (businessTermsOn && !features.includes('business_terms')) features.push('business_terms');
  // MUT-1322 (ADR-710): withholding tax controls, for everyone at once (the clients treat a missing name as off).
  if (withholdingTaxOn && !features.includes('withholding_tax')) features.push('withholding_tax');
  // MUT-2001 (ADR-626): accountant client requests, for everyone at once.
  if (accountantRequestsOn && !features.includes('accountant_requests')) features.push('accountant_requests');
  // MUT-1975 (ADR-627): quotes, for everyone at once (after the phone build that knows them is in the stores).
  if (quotesOn && !features.includes('quotes')) features.push('quotes');
  // MUT-2043 (ADR-630): the phone's business Home, for everyone at once.
  if (businessHomeOn && !features.includes('business_home')) features.push('business_home');
  // MUT-2151 (ADR-637): Issue document leads, for everyone at once.
  if (issueFirstOn && !features.includes('issue_first')) features.push('issue_first');
  // MUT-2152 (ADR-637): next steps and linked documents, for everyone at once (after the accountant's review).
  if (documentFlowOn && !features.includes('document_flow')) features.push('document_flow');
  // MUT-2143 (ADR-639): the delivery note, for everyone at once (after the phone build that knows it is in the stores).
  if (deliveryNotesOn && !features.includes('delivery_notes')) features.push('delivery_notes');
  // MUT-2175 (ADR-643): papers linked from outside, for everyone at once.
  if (linkedPapersOn && !features.includes('linked_papers')) features.push('linked_papers');
  // MUT-2136 (ADR-648): grouped categories and the categories review, for everyone at once (portal and phone together).
  if (categorySetupOn && !features.includes('category_setup')) features.push('category_setup');
  if (budgetOn && !features.includes('budget')) features.push('budget');
  // MUT-2892: inviting an accountant, for every owner; `accountant_access` still names the person's own share links.
  if (accountantAccess && mayInviteAccountant(held) && !features.includes('accountant_invites')) features.push('accountant_invites');
  // MUT-2892 (ADR-363, Basel 2027-01-02): Client books also shows to an accountant who accepted a business's invitation, while
  // one they accepted is still active. Never through a business they work in themselves.
  const worksIn = new Set(loaded.map(({ organization }) => organization.id));
  if (clients?.invitedIds.some((id) => !worksIn.has(id)) && !features.includes('client_books')) features.push('client_books');
  if (portalNavOn && !features.includes('portal_nav')) features.push('portal_nav');
  // MUT-2510 (epic MUT-2509, ADR-759): the phone's new navigation, for everyone at once.
  if (phoneNavOn && !features.includes('phone_nav')) features.push('phone_nav');
  if (approvalNoticesOn && !features.includes('approval_notices')) features.push('approval_notices');
  if (savedItemsOn && !features.includes('saved_items')) features.push('saved_items');
  if (customerRemindersOn && !features.includes('customer_reminders')) features.push('customer_reminders');
  // MUT-2010: for everyone at once.
  if (quoteAcceptOn && !features.includes('quote_accept')) features.push('quote_accept');
  // Epic MUT-2005: the grants of the epic's features arrive with `features` (feature-grants.ts); a `quote_accept` grant needs QUOTES.
  if (!quotesOn && features.includes('quote_accept')) features.splice(features.indexOf('quote_accept'), 1);
  for (const serverOnly of SERVER_ONLY_GRANTS) if (features.includes(serverOnly)) features.splice(features.indexOf(serverOnly), 1);
  // MUT-2012: for everyone at once.
  if (businessPapersOn && !features.includes('business_papers')) features.push('business_papers');
  // MUT-2008: for everyone at once.
  if (repeatDocumentsOn && !features.includes('repeat_documents')) features.push('repeat_documents');
  // MUT-2009 (epic MUT-2005): for everyone at once.
  if (contactImportOn && !features.includes('contact_import')) features.push('contact_import');
  // MUT-2211 (epic MUT-2005): for everyone at once.
  if (listExportOn && !features.includes('list_export')) features.push('list_export');
  // MUT-2274: for everyone while HOW_TO_PAY is on; a grant already names it.
  if (howToPayOn && !features.includes('how_to_pay')) features.push('how_to_pay');
  // MUT-2322: Collections rides on Remind, so only beside `customer_reminders` (flag or grant).
  if (collectionsOn && features.includes('customer_reminders') && !features.includes('collections')) features.push('collections');
  // MUT-2314 (epic MUT-2310, ADR-726): the phone's one current profile, for everyone at once.
  if (oneProfileOn && !features.includes('one_profile')) features.push('one_profile');
  // MUT-2449 (epic MUT-2445, ADR-750): the built-in Personal is You, for everyone at once.
  if (personalYouOn && !features.includes('personal_you')) features.push('personal_you');
  // MUT-2456 (epic MUT-2446, ADR-750): goals, for everyone at once.
  if (yourYearOn && !features.includes('your_year')) features.push('your_year');
  if (moneyInOn && !features.includes('money_in')) features.push('money_in');
  if (coreInvoicingOn && !features.includes('core_invoicing')) features.push('core_invoicing');
  if (savingsGoalsOn && !features.includes('savings_goals')) features.push('savings_goals');
  // MUT-2452 (epic MUT-2445, ADR-750): Pay yourself, for everyone at once.
  if (ownWithdrawalsOn && !features.includes('own_withdrawals')) features.push('own_withdrawals');
  const you = personalYouOn ? loaded.find(({ organization }) => isYou(organization, user.id)) : undefined;
  // MUT-2298 (epic MUT-2105): the page layout editors, for everyone at once.
  if (pageLayoutOn && !features.includes('page_layout')) features.push('page_layout');
  // MUT-1962 (ADR-554): one business identity, for everyone at once.
  if (oneBusinessIdentityOn && !features.includes('one_business_identity')) features.push('one_business_identity');
  // MUT-1615 (ADR-503): the document look picker, for everyone at once.
  if (documentLookOn && !features.includes('document_look')) features.push('document_look');
  // MUT-1711 (ADR-508): accountant-client conversations, for everyone at once.
  if (accountantThreadsOn && !features.includes('accountant_threads')) features.push('accountant_threads');
  features.splice(0, features.length, ...visibleFeatures(features, held));
  // MUT-731 (ADR-284): the person's plan from the same billing read; Starter publishes its one business as the cap.
  const ownEntitlements = billingRead ? loaded.filter(({ organization }) => profileOwnerOf(organization) === user.id).map(({ organization }) => billingRead.entitlements.get(organization.id)!) : [];
  const currentPlan = billingRead ? currentPlanOf(ownEntitlements) : null;
  // MUT-2630: a business's own line lends the person no plan; their business count is that of their own.
  const countPlan = billingRead ? (currentPlanOf(ownEntitlements.filter((e) => e.source !== 'ORGANIZATION')) ?? (ownEntitlements.some((e) => e.source === 'ORGANIZATION') ? FREE_PLAN : null)) : null;
  const starterCap = countPlan === FREE_PLAN ? (await limitsOf(store, billingAt ?? new Date())).starter.businesses + 1 : null;
  // BAR-76: the plan's business count as POST /v1/profiles applies it, from the same billing read.
  // As POST counts them: a business with a line of its own, paid or not; one that waits for its first (MUT-2855) counts.
  const ownLines = ownLinesOf(billingRead?.facts.lines, billingAt ?? new Date());
  const businesses = billingRead && countPlan && enforcedBusinessCapsOf(store.billing.paidBusinessCaps).has(countPlan)
    ? planBusinessesView(countPlan as UsagePlan, await limitsOf(store, billingAt ?? new Date()), loaded.map(({ organization }) => organization).filter((o) => profileOwnerOf(o) === user.id), (id) => billingRead.entitlements.get(id)?.source === 'MALAFAT' || ownLines.has(id))
    : null;
  const payPerBusiness = businesses !== null && maySellAnother(businesses, ownEntitlements.some(waitsForItsBill)) && (await billedPerBusiness(store, user.id)) !== null;
  // MUT-1013: AI receipt reading, from the same billing read (no query of its own beyond the person's row and meter).
  const receiptAi = billingRead
    ? await receiptAiViewFor(store, user.id, billingAt!, receiptAiOn, loaded.map(({ organization }) => ({ organization, entitlement: billingRead.entitlements.get(organization.id) ?? null })))
    : null;
  const planView = billingRead
    ? { current: currentPlan, businesses: businessesView(billingRead.businessCaps.get(user.id) ?? null), soloTrialOffer: false }
    : null;
  const invitations: Awaited<ReturnType<typeof invitationsFor>> | null = await invitationsFor(store, user, billingAt ?? new Date());
  // MUT-834 (Q2 = B): the handovers asked of this person, from the invite rows already read (they co-own those profiles).
  const handoverOffers = invites ? handoverOffersFor(user.id, invites.rows, invites.at, loaded.map(({ organization }) => organization), ownerEntries) : [];
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      phone: user.phone,
      locale: user.locale,
      malafatSuggestions: resolveMalafatSuggestions(user.malafatSuggestions),
      // MUT-596: false for an account Sign in with Malafat created, until the person adds a passkey or their own password.
      // MUT-1044 (ADR-378): an account the phone made from an emailed code has that code as its own way in.
      ownSignIn: codeIsOwnWayIn(user) || passkeyCount > 0,
      ownPassword: user.passwordChosen,
      trialPrompt: resolveTrialPrompt(user.trialPrompt),
      // MUT-370 (D3, D9): the server decides whether to suggest a passkey; null where it offers none.
      passkeyPrompt: passkeyPrompt && passkeyPromptView(passkeyPrompt.prompt, passkeyPrompt.passkeys, passkeysAt!, user.closure !== null),
      status: user.status,
      // MUT-333: while closing, the clients show only Keep my account and Sign out.
      closure: user.closure ? { requestedAt: user.closure.requestedAt.toISOString(), deleteAfter: user.closure.deleteAfter.toISOString() } : null,
      // MUT-433: read on every request, never cached, so an operator's revoke shows at once. MUT-736: `invoicing` for
      // everyone while INVOICING_FOR_ALL is on, so the portal and every shipped phone build open issuing.
      features,
      // MUT-459: only an operator's /v1/me names it; the console's link and pages hang off this.
      ...(user.operatorAt ? { operator: true as const } : {}),
      // MUT-580: only an active partner's /v1/me names it, while the program is on (the features list above says nothing more).
      ...(partnerProgramOn && user.status === 'ACTIVE' && features.includes('partner_program') ? { partner: true as const } : {}),
      twoFactor,
      // MUT-787 (ADR-363): the account's roles, stored. `business` is the person's own choice (signup, a business
      // profile or You); `accountant` is the operator's. A client-book grant alone gives neither.
      roles: accountRolesOf(user),
      // MUT-2121 (ADR-638): the profile logging starts in (null when it has left this list or is hidden) and the Hide Personal switch.
      defaultProfileId: effectiveDefaultProfileId(user, loaded.map(({ organization, membership }) => ({ organization, role: membership.role }))),
      personalHidden: user.personalHidden === true,
    },
    profiles,
    limits: businesses
      ? { ownedProfiles, maxOwnedProfiles: businesses.storeCap, businesses: { owned: businesses.owned, cap: businesses.cap, plan: businesses.plan, ...(payPerBusiness ? { payPerBusiness: true as const } : {}) } }
      : { ownedProfiles, maxOwnedProfiles: starterCap === null ? maxOwnedProfiles : Math.min(maxOwnedProfiles, starterCap) },
    currencies: [...SUPPORTED_CURRENCIES],
    terms: termsNow,
    billingStanding: entitlements && billingGate ? personStanding([...entitlements.values()].map((e) => e.state)) : null,
    ...(planView ? { plan: planView } : {}),
    ...(receiptAi ? { receiptAi } : {}),
    // MUT-1060 (D10): from the same billing read: full when any of the person's profiles is covered by a paid plan.
    ...(booksCheckOn ? { booksCheck: { access: booksCheckMeAccess(billingRead ? [...billingRead.entitlements.values()] : []) } } : {}),
    // MUT-1158: the person's own Claude switch; never in a delegated Me.
    ...(agentView ? { agentAccess: agentView } : {}),
    // MUT-1464 (ADR-479): present (true or false) only while the desk is on; never in a delegated Me.
    ...(supportUnread !== null ? { supportUnread } : {}),
    // MUT-2083 (ADR-631): something new in the bell (messages, inquiries, requests, reminders); only with BUSINESS_HOME, never in a delegated Me (delegatedMe keeps only user, profiles and limits).
    ...(notificationsUnread !== null ? { notificationsUnread } : {}),
    // Optional in the shape so a delegated Me (delegatedMe) leaves it out; never empty while the catalog has a person-scope ask.
    ...(consents.length > 0 ? { consents } : {}),
    // MUT-2381: present only while due; never in a delegated Me.
    ...(marketingAsk ? { marketingEmailAsk: { due: true as const } } : {}),
    // MUT-981: only when there are some (absent = 0); never in a delegated Me.
    ...(unreadAccountantMessages.total > 0 ? { unreadAccountantMessages: unreadAccountantMessages.total } : {}),
    // MUT-1711: per profile, the accountants' messages the person has not read; present only while accountant messages are on.
    ...(unreadAccountantMessages.byProfile ? { accountantUnread: unreadAccountantMessages.byProfile } : {}),
    // MUT-1151: only when there are some (absent = none); never in a delegated Me.
    ...(securityAlerts.length > 0 ? { securityAlerts: securityAlerts.map(securityAlertView) } : {}),
    ...(clients ? { clients: withWriteLevel(clients.rows, accountantWriteOn), clientBooks: clientBooksSummaryOf(clients.activeCount, plan, accountantPlan) } : {}),
    ...(accountantOfficeOn ? { office: await officeViewOf(store, user.id) } : {}),
    // MUT-834: only when there are some (absent = none); never in a delegated Me.
    ...(handoverOffers.length > 0 ? { handoverOffers } : {}),
    // MUT-306 (DR12): the firms this person's address is invited to, for "Invited" in the profile switchers. Never in a
    // delegated Me (Malafat's token sees the tenant's profile alone).
    ...(invitations ? { invitations } : {}),
    // MUT-2449: which of `profiles` is the person; other profiles typed PERSONAL are not. Never in a delegated Me.
    ...(you ? { you: { profileId: you.organization.id } } : {}),
    ...(coreInvoicingOn ? { countryLayers: countryLayers() } : {}),
  };
}

/**
 * Every feature flag `buildMe` reads, from the request's context, in one place: GET /v1/me and the sign-in responses
 * (sessions, device sessions, Malafat sign-in) all answer through it, so they can never disagree (MUT-1158).
 * `billingAt` is the caller's own: GET /v1/me reads it only on a billing server.
 */
const buildMeBase = (c: Context<AppEnv>, store: LedgerStore, user: UserRecord, terms: CurrentTerms | null, billingAt: Date | null) =>
  buildMe(store, user, terms, billingAt, c.get('billingGate'), passkeysClockOf(c), ownedProfileCap(c), c.get('accountantAccess'), c.get('accountantPlan'), c.get('twoFactorIssuingGate'), c.get('invoicingForAll'), c.get('receiptAi'), c.get('partnerProgram'), c.get('ownerInvites'), c.get('payroll'), c.get('booksCheck'), c.get('moments'), c.get('invoiceInbox'), c.get('invoiceCopies'), c.get('supportDesk'), c.get('projectsV2'), c.get('clientIdentity'), c.get('documentActions'), c.get('businessDetails'), c.get('documentSend'), c.get('reviewInbox'), c.get('documentSms'), c.get('cheques'), c.get('documentLook'), c.get('accountantThreads'), c.get('accountantOffice'), c.get('accountantWrite'), c.get('supplierCredits'), c.get('paymentLines'), c.get('writeOff'), c.get('agentAccessForAll'), c.get('taxDetailsRequired'), c.get('form101'), c.get('form101SignInApp'), c.get('oneBusinessIdentity'), c.get('sectionTools'), c.get('businessTerms'), c.get('accountantRequests'), c.get('quotes'), c.get('businessHome'), c.get('issueFirst'), c.get('documentFlow'), c.get('deliveryNotes'), c.get('linkedPapers'), c.get('categorySetup'), c.get('savedItems'), c.get('customerReminders'), c.get('quoteAccept'), c.get('businessPapers'), c.get('repeatDocuments'), c.get('contactImport'), c.get('listExport'), c.get('howToPay'), c.get('pageLayout'), c.get('withholdingTax'), c.get('collections'), c.get('oneProfile'), c.get('now')(), c.get('generalLedger'), c.get('agentReviews'), c.get('documentInquiries'), c.get('budget'), c.get('personalYou'), c.get('savingsGoals'), c.get('ownWithdrawals'), c.get('portalNav'), c.get('phoneNav'), c.get('approvalNoticesOn'), { ...clientNotices((name) => c.req.header(name)), clientRequests: c.get('clientRequests') ?? null, answeredRequest: c.get('answeredRequest') ?? null }, c.get('yourYear'), c.get('moneyIn'), c.get('payrollHoursDesk'), c.get('invoicingJurisdictions').includes(CORE_LIVE), c.get('malafatMoneyRights') === true);

/**
 * BAR-77 (ADR-720, ADR-721): for a person with a Barmajiyat link, `identity` says how many Barmajiyat passkeys they hold
 * (asked of the passkey service by uid) and whether the passkey door is on. An unknown count (the service is down or not
 * configured) hides the passkey suggestion rather than risk offering one to someone who has it; the door stays on.
 * Nothing changes for a person with no link.
 */
type MeBody = Awaited<ReturnType<typeof buildMeBase>>;
export async function withIdentity(c: Context<AppEnv>, store: LedgerStore, user: UserRecord, me: MeBody): Promise<MeBody> {
  const link = await store.barmajiyatIdentities.findByUser(user.id);
  if (!link) return me;
  const service = c.get('passkeyService');
  const [passkeys, passkeyDoor] = service ? await Promise.all([service.count(link.uid), service.door()]) : [null, true];
  const suppressed = passkeys === null || passkeys > 0;
  const { passkeyPrompt } = me.user;
  return { ...me, user: { ...me.user, ...(passkeyPrompt && suppressed ? { passkeyPrompt: { ...passkeyPrompt, due: false } } : {}), identity: { passkeys, passkeyDoor, ...(link.email ? { email: link.email } : {}) } } } as MeBody;
}

/**
 * MUT-2856 (ADR-841): the person's money right on each Malafat firm whose team the Team service owns. Its presence is how
 * Malafat knows the rights are on here; a firm kept any other way never carries it. Assigned in place, as `barmajiyatBill`.
 */
async function withMoneyRights(c: Context<AppEnv>, store: LedgerStore, userId: string, me: MeBody): Promise<void> {
  if (!c.get('malafatMoneyRights')) return;
  for (const p of me.profiles) {
    if (!(await takesMoneyRights(store, p.id))) continue;
    const membership = await store.memberships.find(userId, p.id);
    if (membership) Object.assign(p, { moneyRight: heldMoneyRight(membership) ?? 'OWNER' });
  }
}

/** MUT-2706: marks the profiles whose bill the person can open (identity/bill-page.ts). */
async function withBillPages(store: LedgerStore, userId: string, me: MeBody, closedAt: Date | null): Promise<MeBody> {
  const mine = me.profiles.filter((p) => !p.isPersonalDefault && (p.owned || p.role === 'OWNER')).map((p) => p.id);
  if (mine.length === 0) return me;
  const pages = await billPagesOf(store, userId, await store.organizations.getByIds(mine));
  // ADR-811: while payments are closed a bill page has nothing for a business that pays for no plan.
  const open = closedAt && pages.size > 0 ? await businessesWithOwnLine(store, userId, [...pages], closedAt) : pages;
  // Assigned in place: a spread over Me's inferred profile type runs the type check out of memory.
  for (const p of me.profiles) if (open.has(p.id)) Object.assign(p, { barmajiyatBill: true });
  return me;
}

/**
 * BAR-69: with the Team profile list on (`teamProfiles`), a person linked to Identity gets the server-merged list:
 * TEAM businesses they were removed from leave `profiles`, and TEAM businesses without an MTB3A role come as `teamNoAccess`.
 * BAR-77's identity facts are added after it.
 */
export async function buildMeFor(c: Context<AppEnv>, store: LedgerStore, user: UserRecord, terms: CurrentTerms | null, billingAt: Date | null) {
  // BAR-131: before the list is read, so a business added now is on it. Never for a delegated token, which makes nothing of the person's own.
  if (!c.get('identity')?.via) await c.get('addOwnedTeamBusinesses')?.(user.id, c.get('requestId'));
  const base = await buildMeBase(c, store, user, terms, billingAt);
  // ADR-811: a business is made to be bought only while anyone can pay.
  if (!c.get('paymentsOpen')) delete (base.limits.businesses as { payPerBusiness?: boolean } | null | undefined)?.payPerBusiness;
  const view = c.get('teamProfiles');
  const me = view ? applyTeamDecision(base, await view.decide(user.id, base.profiles.filter((p) => p.type === 'BUSINESS').map((p) => p.id))) : base;
  // MUT-1851: only where an office may ask, so no other phone ever waits for the list.
  const asked = c.get('askedForDocuments');
  if (asked && (await asked(me.profiles.filter((p) => p.owned).map((p) => p.id)))) me.user.features.push('document_requests');
  const identified = await withIdentity(c, store, user, me);
  // MUT-2706: never for a delegated token, which shows nothing of the person's own.
  const withId = c.get('identity')?.via ? identified : await withBillPages(store, user.id, identified, c.get('paymentsOpen') ? null : c.get('now')());
  await withMoneyRights(c, store, user.id, withId);
  // MUT-2258: the reviewer's open count, only while the review desk is on for him.
  const reviewer = await reviewerOfMe(c, store, user.id);
  const barmajiyatRequired = await owesLinkHere(c, store, user);
  return { ...withId, ...(reviewer ? { reviewer } : {}), ...(barmajiyatRequired ? { barmajiyatRequired: true as const } : {}) };
}

/**
 * BARMAJIYAT_REQUIRED: whether this surface shows the Barmajiyat screen. A sign-in answers with Me before there is a session
 * on the request, so there the surface is the one that asked: the phone names its platform or calls a device route.
 */
async function owesLinkHere(c: Context<AppEnv>, store: LedgerStore, user: UserRecord): Promise<boolean> {
  const door = c.get('barmajiyatDoor') ?? DOOR_OFF;
  const identity = c.get('identity');
  if (identity?.via) return false;
  const kind = identity?.session?.kind ?? (c.req.header('x-app-platform') || c.req.path.includes('/device-') ? 'device' : 'cookie');
  return doorCovers(door, kind, (name) => c.req.header(name)) && owesLink(store, user.id);
}

/** MUT-1158: `agentAccess` in Me; typed nullable so a delegated Me (delegatedMe) can leave it out. */
function agentAccessView(on: boolean): { on: boolean } | null {
  return { on };
}

/** MUT-834: pending, unexpired HANDOVER invites naming `userId`, oldest first, with the asking main owner's name. */
function handoverOffersFor(userId: string, rows: readonly OwnerInviteRecord[], at: Date, organizations: readonly Organization[], owners: readonly ProfileOwnerEntry[]) {
  return rows
    .filter((i) => i.kind === 'HANDOVER' && i.targetUserId === userId && ownerInviteStateOf(i, at) === 'pending')
    .flatMap((i) => {
      const organization = organizations.find((o) => o.id === i.organizationId);
      if (!organization) return [];
      const from = owners.find((o) => o.organizationId === i.organizationId && o.userId === i.invitedByUserId);
      return [{ inviteId: i.id, profileId: i.organizationId, profileName: organization.name, fromName: from?.displayName.trim() || null, fromEmail: from?.email ?? null, expiresAt: i.expiresAt.toISOString() }];
    });
}

/** MUT-306: the live invitations to the person's address, on firms that still manage their members here; oldest first. */
async function invitationsFor(store: LedgerStore, user: UserRecord, at: Date) {
  const pending = await store.firmInvitations.listPendingForEmail(user.email, at);
  const rows = await Promise.all(
    pending.map(async (i) => {
      const [organization, inviter] = await Promise.all([store.organizations.getById(i.organizationId).then((o) => (o ? withOwnerTeamAccessOne(store, o) : null)), i.invitedByUserId ? store.users.getById(i.invitedByUserId) : null]);
      if (!organization || teamRefusal(organization) !== null) return null;
      const firmNames = (await store.businessBrand.names([organization.id])).get(organization.id);
      return { id: i.id, firmName: organization.name, ...(firmNames ? { firmNames } : {}), role: i.role, invitedByName: inviter?.displayName ?? null, expiresAt: i.expiresAt.toISOString() };
    }),
  );
  return rows.filter((r) => r !== null);
}

/**
 * MUT-1060 (D9, D10): `full` when any profile the person is on is covered by a paid plan (a running trial is not paid;
 * Malafat's tenants count as paid, never metered), else `counts`. Each profile's own access: GET /v1/books-check/latest.
 */
function booksCheckMeAccess(entitlements: readonly Entitlement[]): 'full' | 'counts' {
  const paid = entitlements.some((e) => e.source === 'MALAFAT' || (e.source !== 'TRIAL' && (e.state === 'ACTIVE' || e.state === 'GRACE') && e.tier !== null && PLAN_FEATURES[planOfTier(e.tier)].booksCheck));
  return paid ? 'full' : 'counts';
}

/** MUT-731: the pick-your-business state, only while there is something to pick. */
/**
 * BAR-76: the businesses a plan counts (`planBusinessCountOf`'s rule, from profiles already read): the person's own
 * profiles but the personal one and Malafat-covered businesses. Null where the plan has no business count.
 */
function planBusinessesView(plan: UsagePlan, limits: LimitsTable, own: readonly Organization[], malafat: (id: string) => boolean): { plan: UsagePlan; cap: number; owned: number; storeCap: number } | null {
  const cap = stockLimitOf(plan, 'businesses', limits);
  if (cap === null) return null;
  const uncounted = own.filter((o) => o.personalOwnerUserId !== null || malafat(o.id)).length;
  return { plan, cap, owned: own.length - uncounted, storeCap: cap + uncounted };
}

function businessesView(state: BusinessCapState | null) {
  if (!state || state.businesses.length <= state.cap) return null;
  return { cap: state.cap, active: state.active, readOnly: state.readOnly, mustChoose: state.mustChoose };
}

/**
 * MUT-736 (ADR-282): the person's features as the clients read them. With INVOICING_FOR_ALL on, `invoicing` is named
 * for everyone (whether a given profile issues is still the issuing routes' rule: a business profile, not Malafat's).
 */
export function withInvoicingForAll(granted: readonly string[], invoicingForAll: boolean): string[] {
  return invoicingForAll && !granted.includes('invoicing') ? [...granted, 'invoicing'] : [...granted];
}

/**
 * MUT-593 (ADR-254 D9): Me as Malafat sees it when acting as the person — the tenant's profile alone, and none of the
 * person's own standing: no accountant client books, no billing standing (their own profiles' bills), no operator flag.
 */
function delegatedMe(me: Awaited<ReturnType<typeof buildMe>>, via: DelegatedVia): Awaited<ReturnType<typeof buildMe>> {
  // `withIdentity` adds it after Me is built, so the built type doesn't name it.
  const { operator, identity, ...rest } = me.user as typeof me.user & { identity?: { passkeys: number | null; passkeyDoor: boolean; email?: string } };
  void operator;
  // MUT-1784: the address they sign in to Barmajiyat with is theirs to read, not a connected app's.
  const person = identity ? { ...rest, identity: { passkeys: identity.passkeys, passkeyDoor: identity.passkeyDoor } } : rest;
  // MUT-509: the inbox's routes are a person's session only (PERSON), never a delegated token's.
  const user = { ...person, features: person.features.filter((f) => f !== 'invoice_inbox' && f !== 'invoice_copies' && f !== 'accountant_threads' && f !== 'savings_goals' && f !== 'own_withdrawals' && f !== 'phone_nav' && f !== 'approval_notices' && f !== 'document_requests' && f !== 'client_books') };
  return { user, profiles: me.profiles.filter((p) => p.id === via.organizationId), limits: me.limits, currencies: me.currencies, terms: me.terms, billingStanding: null };
}

/** MUT-324: the current version, and whether the person's latest acceptance covers it (D10). */
async function termsStatus(store: LedgerStore, userId: string, terms: CurrentTerms) {
  const latest = await store.users.latestTermsAcceptance(userId);
  return { version: terms.version, accepted: termsAccepted(latest?.version ?? null, terms.version) };
}

/** MUT-1151 (ADR-420): the newest unseen alerts Me carries (the clients show the newest). */
const SECURITY_ALERTS_SHOWN = 3;

/** MUT-1151 (ADR-420): one alert as Me shows it. */
export function securityAlertView(a: SecurityAlertRecord): { id: string; kind: SecurityAlertRecord['kind']; at: string; device: string | null; profileId: string | null; profileName: string | null } {
  return { id: a.id, kind: a.kind, at: a.createdAt.toISOString(), device: a.details.device ?? null, profileId: a.profileId, profileName: a.details.profileName ?? null };
}

/** MUT-710 (ADR-274 D8): Me's and GET /v1/me/two-factor's view of the person's two-step sign-in. */
export async function twoFactorStateOf(store: LedgerStore, userId: string, issuingGate: boolean): Promise<{ enabled: boolean; method: 'totp' | 'email' | null; recoveryCodesLeft: number; requiredForIssuing: boolean }> {
  // With the issuing gate off (TWO_FACTOR_ISSUING_GATE_ENABLED), nothing requires it, so it can always be turned off.
  const [state, recoveryCodesLeft, requiredForIssuing] = await Promise.all([store.twoFactor.get(userId), store.twoFactor.recoveryCodesLeft(userId), issuingGate ? store.twoFactor.ownsIssuingProfile(userId) : false]);
  return { enabled: state !== null, method: state?.method ?? null, recoveryCodesLeft: state ? recoveryCodesLeft : 0, requiredForIssuing };
}

/** MUT-2028: `income.owedVatDefault` and `income.owedVatRateBasisPoints` on a /v1/me profile. */
function withOwedVatDefault<P extends { income: object }>(profile: P, vat: { owedVatDefault: boolean | null; owedVatRateBasisPoints: number | null } | undefined): P {
  return { ...profile, income: { ...profile.income, owedVatDefault: vat?.owedVatDefault ?? null, owedVatRateBasisPoints: vat?.owedVatRateBasisPoints ?? null } };
}
