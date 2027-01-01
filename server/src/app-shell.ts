import type { HoursDesk } from './payroll/hours/desk.js';
import { loggedServerEvents, type ServerEvents } from './analytics/server-events.js';
import type { PasskeyServiceClient } from './identity/passkey-client.js';
import type { TeamProfilesView } from './identity/team-profiles.js';
import type { AddOwnedTeamBusinesses } from './identity/team-businesses.js';
import { validationDetails } from './auth/common-passwords.js';
import { PeriodClosed } from './close/period.js';
import { randomUUID } from 'node:crypto';
import { OpenAPIHono } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv, InvoiceInboxDoor } from './auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from './billing/accountant-plan.js';
import { DOOR_OFF, type BarmajiyatDoor } from './auth/barmajiyat-door.js';
import type { MoveOwnedTeams } from './identity/team-owner-move.js';
import { ApiError } from './errors.js';
import { DEFAULT_LIVE_JURISDICTIONS } from './issuing/jurisdictions.js';
import type { Logger } from './logger.js';
import { NOOP_REPORTER, type ErrorReporter } from './observability/reporter.js';
import { SENTRY_RULES } from './observability/sentry-rules.js';

export interface ApiShellDependencies {
  /** Injectable clock so tests can control expiry and rate windows. */
  now: () => Date;
  logger: Logger;
  /** MUT-148: where errors logged as errors are also reported. Absent = none (the portal's local mode, ADR-024). */
  reporter?: ErrorReporter;
  /** MUT-361: whether the lapse gate is enforced (billing/gate.ts). Absent = off (tests, the portal's local mode). */
  billingGate?: boolean;
  /** MUT-370 (D9): whether this server offers passkeys (WEBAUTHN_RP_ID set). Absent = off (the portal's local mode). */
  passkeys?: boolean;
  /** BAR-77: the passkey service client; absent = none. */
  passkeyService?: PasskeyServiceClient | null;
  /** BAR-77: the sink of the API's own analytics events (signed_in, passkey_sign_in_*); absent = a log line. */
  serverEventSink?: ServerEvents;
  /** MUT-474: a dev server's owned-profile cap (QA_MAX_OWNED_PROFILES). Absent = the product limit. */
  maxOwnedProfiles?: number | undefined;
  /** MUT-559 (ACCOUNTANT_ACCESS): whether /v1/me lists `clients`. Absent = off (the portal's local mode). */
  accountantAccess?: boolean;
  /** MUT-1098 (OWNER_INVITES): whether the profile responses list `ownerInvites`. Absent = off (the portal's local mode). */
  ownerInvites?: boolean;
  /** MUT-992 (PAYROLL): whether /v1/me may name `payroll` in features. Absent = off (the portal's local mode). */
  payroll?: boolean;
  /** MUT-2575 (PAYROLL_HOURS): /v1/me names `payroll_hours`, and the bell lists the months that arrived. Absent = off. */
  payrollHoursDesk?: HoursDesk | null;
  /** MUT-1901 (FORM_101): whether /v1/me may name `form_101` (only beside `payroll`). Absent = off. */
  form101?: boolean;
  /** MUT-1903 (FORM_101_SIGNER=inApp): `form_101_sign_in_app` in /v1/me beside `form_101`. */
  form101SignInApp?: boolean;
  /** MUT-1406 (CLIENT_IDENTITY): whether /v1/me carries `taxIdentityState` and `client_identity`. Absent = off (the portal's local mode). */
  clientIdentity?: boolean;
  /** MUT-1060 (BOOKS_CHECK): whether /v1/me carries `booksCheck`. Absent = off (the portal's local mode). */
  booksCheck?: boolean;
  /** MUT-1224 (MOMENTS_ENGINE): whether /v1/me names `moments` in features. Absent = off (the portal's local mode). */
  moments?: boolean;
  /** MUT-509 (INVOICE_INBOX) and MUT-1294: who has the invoice inbox. Absent = 'off' (the portal's local mode). */
  invoiceInbox?: InvoiceInboxDoor;
  /** MUT-1297 (INVOICE_COPIES): the copies address beside the inbox. Absent = off. */
  invoiceCopies?: boolean;
  /** MUT-1240 (SUPPORT_DESK_ENABLED): whether /v1/me names `support` in features. Absent = off (the portal's local mode). */
  supportDesk?: boolean;
  /** MUT-1456 (PROJECTS_V2): projects replace expense groups for the clients. */
  projectsV2?: boolean;
  /** MUT-1563 (DOCUMENT_INQUIRIES, ADR-747): questions about a record; list rows carry `openInquiry`. */
  documentInquiries?: boolean;
  /** MUT-1589 (DOCUMENT_ACTIONS): whether /v1/me names `document_actions` in features. Absent = off (the portal's local mode). */
  documentActions?: boolean;
  /** MUT-1435 (DOCUMENT_SEND): whether /v1/me names `document_send` in features. Absent = off. */
  documentSend?: boolean;
  /** MUT-1436 (DOCUMENT_SMS): whether /v1/me names `document_sms` in features. Absent = off. */
  documentSms?: boolean;
  /** MUT-1489 (REVIEW_INBOX): whether /v1/me names `review_inbox` in features. Absent = off (the portal's local mode). */
  reviewInbox?: boolean;
  /** MUT-1391 (AGENT_REVIEWS): whether /v1/me names `agent_reviews` in features. Absent = off (the portal's local mode). */
  agentReviews?: boolean;
  /** MUT-1606 (BUSINESS_DETAILS, ADR-488): the printed account's transfer details and the transfer answer. Absent = off. */
  businessDetails?: boolean;
  /** MUT-1853 (TAX_DETAILS_REQUIRED, ADR-541): a business customer carries its number for tax documents and a business profile's tax identity gates issuing. Absent = off. */
  taxDetailsRequired?: boolean;
  /** MUT-1988 (SECTION_TOOLS, ADR-562): `section_tools` in /v1/me features: the phone's Expenses and Income search, filters and Add tiles. Absent = off. */
  sectionTools?: boolean;
  /** MUT-2035 (BUSINESS_TERMS, epic MUT-2025, ADR-567): `business_terms` in /v1/me features. Absent = off. */
  businessTerms?: boolean;
  /** MUT-2305 (CUSTOMER_FIRST_STRICT, ADR-712): the S4 refusal of a receipt with no customer and no Skip. Absent = off. */
  customerFirstStrict?: boolean;
  /** MUT-1322 (WITHHOLDING_TAX, ADR-710): `withholding_tax` in /v1/me features; `withholding` input answers 422 while off. Absent = off. */
  withholdingTax?: boolean;
  /** BARMAJIYAT_REQUIRED (auth/barmajiyat-door.ts). Absent = off. */
  barmajiyatDoor?: BarmajiyatDoor;
  /** Absent or null = the reconciler moves a linked owner alone. */
  moveOwnedTeams?: MoveOwnedTeams | null;
  /** BAR-69 (TEAM_PROFILE_LIST): /v1/me's profile list merged with the Team service. Absent = off. */
  teamProfiles?: TeamProfilesView | null;
  /** BAR-131 (TEAM_PROFILE_LIST): a business the person owns elsewhere gets its record when they open MTB3A. Absent = off. */
  addOwnedTeamBusinesses?: AddOwnedTeamBusinesses | null;
  /** MUT-2043 (BUSINESS_HOME, epic MUT-2041, ADR-630): `business_home` in /v1/me features and GET /v1/profiles/{id}/home. Absent = off. */
  businessHome?: boolean;
  /** MUT-2088 (ADR-640): statements are on here (BANK_STATEMENTS with OCR and attachments): Home carries the statement schedule. Absent = off. */
  statements?: boolean;
  /** MUT-2151 (ISSUE_FIRST, epic MUT-2132, ADR-637): `issue_first` in /v1/me features; the apps lead with Issue document. Absent = off. */
  issueFirst?: boolean;
  /** MUT-2001 (ACCOUNTANT_REQUESTS): /v1/me names `accountant_requests`. */
  accountantRequests?: boolean;
  /** MUT-1962 (ONE_BUSINESS_IDENTITY, ADR-554): one business identity. Absent = off. */
  oneBusinessIdentity?: boolean;
  /** MUT-1443 (CHEQUES, ADR-493): cheques; off, the routes answer 404 and the `cheque` field is refused. Absent = off. */
  cheques?: boolean;
  /** MUT-1800 (SUPPLIER_CREDITS, ADR-529): supplier credits; off, the routes answer 404 and the detail fields are absent. Absent = off. */
  supplierCredits?: boolean;
  /** MUT-1975 (QUOTES, ADR-627): quotes; off, issuing or converting one is 422 FEATURE_OFF and the rules hide it. Absent = off. */
  quotes?: boolean;
  /** MUT-2152 (DOCUMENT_FLOW, ADR-637): each document's next steps and chain, and `document_flow` in /v1/me. Absent = off: the fields are absent. */
  documentFlow?: boolean;
  /** MUT-2143 (DELIVERY_NOTES, ADR-639): the delivery note. Absent = off: issuing one is 422 FEATURE_OFF and the rules hide it. */
  deliveryNotes?: boolean;
  /** MUT-2175 (LINKED_PAPERS, ADR-643): linked papers, and `linked_papers` in /v1/me. Absent = off. */
  linkedPapers?: boolean;
  /** MUT-2136 (CATEGORY_SETUP, ADR-648): `category_setup` in /v1/me and the Get started `categories` step. Absent = off. */
  categorySetup?: boolean;
  /** MUT-2007 (SAVED_ITEMS): `saved_items` in /v1/me and its routes. Absent = off. */
  savedItems?: boolean;
  /** MUT-1515 (BUDGET, ADR-743): a profile's budgets. */
  budget?: boolean;
  /** MUT-2540 (epic MUT-2445): the portal's new navigation, the sidebar and its places (PORTAL_NAV). */
  portalNav?: boolean;
  /** MUT-2510 (epic MUT-2509, ADR-759), PHONE_NAV: `phone_nav` in /v1/me features, the phone's new navigation. Absent = off. */
  phoneNav?: boolean;
  /** MUT-2525 (APPROVAL_NOTICES): `approval_notices` in /v1/me features. Absent = off. */
  approvalNotices?: boolean;
  /** MUT-2006 (CUSTOMER_REMINDERS): `customer_reminders` in /v1/me and its routes. Absent = off. */
  customerReminders?: boolean;
  /** MUT-2012 (BUSINESS_PAPERS): standard business papers with expiry reminders and share links (the business paper routes, the daily sweep). Absent = off. */
  businessPapers?: boolean;
  /** MUT-2010 (QUOTE_ACCEPT): a customer accepts a quote on its public link (the quote link routes, `acceptance` on quotes); needs QUOTES on. Absent = off. */
  quoteAccept?: boolean;
  /** MUT-2008 (REPEAT_DOCUMENTS): documents repeated on a schedule (the repeat routes, REPEAT items in To issue, fromRepeat on the issue). Absent = off. */
  repeatDocuments?: boolean;
  /** MUT-2009 (epic MUT-2005) (CONTACT_IMPORT): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features. */
  contactImport?: boolean;
  /** MUT-2211 (epic MUT-2005) (LIST_EXPORT): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features. */
  listExport?: boolean;
  /** MUT-2017 (ISSUED_IQR): the iQR on newly issued documents. Absent = off (dark for the MUT-2005 ship; `issued_iqr` grant per person). */
  issuedIqr?: boolean;
  /** MUT-2274 (HOW_TO_PAY): ways to pay for everyone; off, only where the owner holds the `how_to_pay` grant. Absent = off. */
  howToPay?: boolean;
  /** MUT-2257 (REVIEW_DESK): the accountant review desk for every reviewer; off, only where the person holds the `review_desk` grant. Absent = off. */
  reviewDesk?: boolean;
  /** MUT-2322 (COLLECTIONS): Collections, for people with customer reminders on. Absent = off. */
  collections?: boolean;
  /** MUT-2314 (ONE_PROFILE, epic MUT-2310, ADR-726): `one_profile` in /v1/me features; the phone keeps one app-wide current profile. Absent = off. */
  oneProfile?: boolean;
  /** MUT-2449 (PERSONAL_YOU, epic MUT-2445, ADR-750): the built-in Personal is You: `personal_you` in /v1/me features, `you` beside it, and no new accountant access to it. Absent = off. */
  personalYou?: boolean;
  /** MUT-2456 (SAVINGS_GOALS, epic MUT-2446, ADR-750): `savings_goals` in /v1/me features and the goals' routes. Absent = off: 404. */
  savingsGoals?: boolean;
  /** MUT-2462 (YOUR_YEAR, epic MUT-2447, ADR-777): `your_year` in /v1/me features and the regular items' routes. Absent = off: 404. */
  yourYear?: boolean;
  /** MUT-2622 (MONEY_IN, ADR-796): `money_in` in /v1/me features, personal money in's fields and answers. Absent = off. */
  moneyIn?: boolean;
  /** MUT-2452 (OWN_WITHDRAWALS, epic MUT-2445, ADR-750 d5): `own_withdrawals` in /v1/me features and Pay yourself's routes. Absent = off: 404. */
  ownWithdrawals?: boolean;
  /** MUT-1288 (GENERAL_LEDGER): `general_ledger` in /v1/me features, for accountants and bookkeepers. Absent = off. */
  generalLedger?: boolean;
  /** MUT-1750 (PARTNER_APPS): apps behind the switch (Sondok) may be connected. Absent = off. */
  partnerApps?: boolean;
  /** MUT-1662 (WRITE_OFF, ADR-537): Won't be paid; off, the write-off routes answer 404 and /v1/me never names `write_off`. Absent = ON. */
  writeOff?: boolean;
  /** MUT-1481 (PAYMENT_LINES, ADR-534): several payment lines on one issued document; off, more than one is 422 PAYMENT_LINES_OFF. Absent = off. */
  paymentLines?: boolean;
  /** MUT-1615 (DOCUMENT_LOOK_V2): whether /v1/me names `document_look` in features and the letterhead preview answers. Absent = off. */
  documentLook?: boolean;
  /** MUT-2298 (PAGE_LAYOUT with DOCUMENT_LOOK_V2): the page layout is editable and /v1/me names `page_layout`. Absent = off. */
  pageLayout?: boolean;
  /** MUT-1711 (ACCOUNTANT_THREADS, ADR-508): /v1/me names `accountant_threads` and carries `accountantUnread`. Absent = off. */
  accountantThreads?: boolean;
  /** MUT-1547 (ACCOUNTANT_OFFICE, ADR-512): an accountant's client records and ranges are read by their office. Absent = off. */
  accountantOffice?: boolean;
  /** MUT-1725 (ACCOUNTANT_WRITE, ADR-512 d5): a writing grant records and amends in the client's books. Absent = off. */
  accountantWrite?: boolean;
  /** MUT-565 (ACCOUNTANT_PLAN): the client-books cap. Absent = off, no cap. */
  accountantPlan?: AccountantPlanConfig;
  /** MUT-710 (D10, TWO_FACTOR_ISSUING_GATE_ENABLED): whether issuing needs two-step sign-in. Absent = off. */
  twoFactorIssuingGate?: boolean;
  /** MUT-736 (ADR-282, INVOICING_FOR_ALL): every business profile issues, no operator grant. Absent = off (the grant decides). */
  invoicingForAll?: boolean;
  /** MUT-1158 (AGENT_ACCESS_FOR_ALL): the person's Claude switch decides, no operator grant. Absent = off. */
  agentAccessForAll?: boolean;
  /** MUT-725 (ADR-513, MALAFAT_FIRM_ISSUING): issuing on Malafat firms. Absent = off. */
  malafatFirmIssuing?: boolean;
  /** MUT-2856 (ADR-841, MALAFAT_MONEY_RIGHTS): See, Record and Manage on a Malafat firm. Absent = off. */
  malafatMoneyRights?: boolean;
  /** MUT-740 (ADR-287, INVOICING_JURISDICTIONS): the countries whose invoicing rules are live. Absent = Israel only. */
  invoicingJurisdictions?: readonly string[];
  /** MUT-731: a paid plan can be bought here (Checkout configured): PLAN_LIMIT's `canUpgrade`. Absent = false. */
  planCheckout?: boolean;
  /** ADR-811 (PAYMENTS_OPEN): anyone can pay. Absent = closed. */
  paymentsOpen?: boolean;
  /** MUT-1013 (epic MUT-1006, RECEIPT_AI): AI receipt reading runs on this server. Absent = off. */
  receiptAi?: boolean;
  /** MUT-580 (PARTNER_PROGRAM): the partner program runs on this server; /v1/me's `partner` reads it. Absent = off. */
  partnerProgram?: boolean;
}

/**
 * MUT-830: whether a failure is reported to Sentry. An ApiError is reported at 500 or higher unless its code is a
 * configuration-state code (`serverIgnoredCodes` in the scrub contract); anything else is always reported.
 */
function isReportable(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status >= SENTRY_RULES.serverReportsStatusAtLeast && !(SENTRY_RULES.serverIgnoredCodes as readonly string[]).includes(err.code);
}

/**
 * The request-id/validation/error-handling skeleton every `OpenAPIHono<AppEnv>`
 * needs, independent of how it is transported (Node HTTP for `createApp`,
 * an in-page `fetch`-shaped call for the portal's local mode). Carries no
 * context-storage, CSP/no-store headers or access logging — those are
 * `createApp`'s own concerns (MUT-286 Phase A item 1; lifted verbatim from
 * `app.ts`'s former inline definitions, net zero behavior change).
 */
export function createApiShell(deps: ApiShellDependencies): { app: OpenAPIHono<AppEnv> } {
  const { now, logger } = deps;
  const reporter = deps.reporter ?? NOOP_REPORTER;

  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const err = new ApiError('VALIDATION_FAILED', 'Request validation failed', validationDetails(result.error.issues));
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      }
      return undefined;
    },
  });

  app.use('*', async (c, next) => {
    const requestId = c.req.header('x-request-id') ?? randomUUID();
    c.set('requestId', requestId);
    c.set('now', now);
    c.set('billingGate', deps.billingGate ?? false);
    c.set('passkeys', deps.passkeys ?? false);
    c.set('passkeyService', deps.passkeyService ?? null);
    c.set('serverEventSink', deps.serverEventSink ?? loggedServerEvents(logger));
    c.set('twoFactorIssuingGate', deps.twoFactorIssuingGate ?? false);
    c.set('invoicingForAll', deps.invoicingForAll ?? false);
    c.set('agentAccessForAll', deps.agentAccessForAll ?? false);
    c.set('malafatFirmIssuing', deps.malafatFirmIssuing ?? false);
    c.set('malafatMoneyRights', deps.malafatMoneyRights ?? false);
    c.set('invoicingJurisdictions', deps.invoicingJurisdictions ?? DEFAULT_LIVE_JURISDICTIONS);
    c.set('planCheckout', deps.planCheckout ?? false);
    c.set('paymentsOpen', deps.paymentsOpen ?? false);
    c.set('receiptAi', deps.receiptAi ?? false);
    c.set('partnerProgram', deps.partnerProgram ?? false);
    c.set('maxOwnedProfiles', deps.maxOwnedProfiles);
    c.set('accountantAccess', deps.accountantAccess ?? false);
    c.set('ownerInvites', deps.ownerInvites ?? false);
    c.set('payroll', deps.payroll ?? false);
    c.set('payrollHoursDesk', deps.payrollHoursDesk ?? null);
    c.set('form101', deps.form101 ?? false);
    c.set('form101SignInApp', deps.form101SignInApp ?? false);
    c.set('clientIdentity', deps.clientIdentity ?? false);
    c.set('accountantOffice', deps.accountantOffice ?? false);
    c.set('accountantWrite', deps.accountantWrite ?? false);
    c.set('booksCheck', deps.booksCheck ?? false);
    c.set('moments', deps.moments ?? false);
    c.set('invoiceInbox', deps.invoiceInbox ?? 'off');
    c.set('invoiceCopies', deps.invoiceCopies ?? false);
    c.set('supportDesk', deps.supportDesk ?? false);
    c.set('projectsV2', deps.projectsV2 ?? false);
    c.set('documentInquiries', deps.documentInquiries ?? false);
    c.set('documentActions', deps.documentActions ?? false);
    c.set('documentSend', deps.documentSend ?? false);
    c.set('documentSms', deps.documentSms ?? false);
    c.set('reviewInbox', deps.reviewInbox ?? false);
    c.set('agentReviews', deps.agentReviews ?? false);
    c.set('businessDetails', deps.businessDetails ?? false);
    c.set('taxDetailsRequired', deps.taxDetailsRequired ?? false);
    c.set('sectionTools', deps.sectionTools ?? false);
    c.set('businessTerms', deps.businessTerms ?? false);
    c.set('withholdingTax', deps.withholdingTax ?? false);
    c.set('teamProfiles', deps.teamProfiles ?? null);
    c.set('addOwnedTeamBusinesses', deps.addOwnedTeamBusinesses ?? null);
    c.set('barmajiyatDoor', deps.barmajiyatDoor ?? DOOR_OFF);
    c.set('moveOwnedTeams', deps.moveOwnedTeams ?? null);
    c.set('customerFirstStrict', deps.customerFirstStrict ?? false);
    c.set('businessHome', deps.businessHome ?? false);
    c.set('statements', deps.statements ?? false);
    c.set('issueFirst', deps.issueFirst ?? false);
    c.set('accountantRequests', deps.accountantRequests ?? false);
    c.set('oneBusinessIdentity', deps.oneBusinessIdentity ?? false);
    c.set('cheques', deps.cheques ?? false);
    c.set('supplierCredits', deps.supplierCredits ?? false);
    c.set('quotes', deps.quotes ?? false);
    c.set('documentFlow', deps.documentFlow ?? false);
    c.set('deliveryNotes', deps.deliveryNotes ?? false);
    c.set('linkedPapers', deps.linkedPapers ?? false);
    c.set('categorySetup', deps.categorySetup ?? false);
    c.set('savedItems', deps.savedItems ?? false);
    c.set('budget', deps.budget ?? false);
    c.set('portalNav', deps.portalNav ?? false);
    c.set('phoneNav', deps.phoneNav ?? false);
    c.set('approvalNoticesOn', deps.approvalNotices ?? false);
    c.set('customerReminders', deps.customerReminders ?? false);
    c.set('businessPapers', deps.businessPapers ?? false);
    c.set('quoteAccept', (deps.quoteAccept ?? false) && (deps.quotes ?? false));
    c.set('repeatDocuments', deps.repeatDocuments ?? false);
    c.set('contactImport', deps.contactImport ?? false);
    c.set('listExport', deps.listExport ?? false);
    c.set('issuedIqr', deps.issuedIqr ?? false);
    c.set('howToPay', deps.howToPay ?? false);
    c.set('reviewDesk', deps.reviewDesk ?? false);
    c.set('collections', deps.collections ?? false);
    c.set('oneProfile', deps.oneProfile ?? false);
    c.set('personalYou', deps.personalYou ?? false);
    c.set('savingsGoals', deps.savingsGoals ?? false);
    c.set('yourYear', deps.yourYear ?? false);
    c.set('moneyIn', deps.moneyIn ?? false);
    c.set('ownWithdrawals', deps.ownWithdrawals ?? false);
    c.set('generalLedger', deps.generalLedger ?? false);
    c.set('partnerApps', deps.partnerApps ?? false);
    c.set('writeOff', deps.writeOff ?? true);
    c.set('serverEvents', logger);
    c.set('paymentLines', deps.paymentLines ?? false);
    c.set('documentLook', deps.documentLook ?? false);
    c.set('pageLayout', deps.pageLayout ?? false);
    c.set('accountantThreads', deps.accountantThreads ?? false);
    c.set('accountantPlan', deps.accountantPlan ?? ACCOUNTANT_PLAN_OFF);
    // MUT-447 (review): a handled failure inside a partial answer is logged and reported like an unhandled one, so it
    // leaves a trace even where the reporter is a no-op (local mode, tests).
    c.set('reportError', (err: unknown) => {
      logger.error({ requestId, err }, 'handled failure in a partial answer');
      if (isReportable(err)) reporter.captureException(err, { requestId, route: c.req.routePath });
    });
    await next();
  });

  app.onError((err, c) => {
    const requestId = c.get('requestId') ?? 'unknown';
    // ADR-091: reported exactly where it is logged as an error; `routePath` is the template, never the raw path.
    const report = () => reporter.captureException(err, { requestId, route: c.req.routePath });
    // MUT-312: a store write refused by the month close (close/period.ts).
    if (err instanceof PeriodClosed) {
      const closed = new ApiError('PERIOD_CLOSED', `${err.month} is closed`, { month: err.month, closedThrough: err.closedThrough });
      return c.json(closed.toEnvelope(requestId), closed.status);
    }
    if (err instanceof ApiError) {
      if (err.status >= SENTRY_RULES.serverReportsStatusAtLeast) {
        logger.error({ requestId, err }, err.message);
        if (isReportable(err)) report();
      }
      return c.json(err.toEnvelope(requestId), err.status);
    }
    // TD-148 (MUT-235 review): Hono's validator throws a 400 HTTPException for an unparseable body (e.g. a JSON
    // content type with no body). That is the client's input, so it is a validation failure, never a 500.
    if (err instanceof HTTPException && err.status === 400) {
      const invalid = new ApiError('VALIDATION_FAILED', err.message || 'Request body could not be parsed');
      return c.json(invalid.toEnvelope(requestId), invalid.status);
    }
    logger.error({ requestId, err }, 'unhandled error');
    report();
    const internal = new ApiError('INTERNAL', 'Unexpected server error');
    return c.json(internal.toEnvelope(requestId), internal.status);
  });

  app.notFound((c) => {
    const err = new ApiError('NOT_FOUND', `No route for ${c.req.method} ${c.req.path}`);
    return c.json(err.toEnvelope(c.get('requestId')), err.status);
  });

  return { app };
}
