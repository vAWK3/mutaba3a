import type { HoursDesk } from '../payroll/hours/desk.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { ApprovalNotices } from '../expenses/approval-notices.js';
import { ledgerPrincipalRefusal } from '../general-ledger/access.js';
import { savingsGoalRefusal } from '../savings-goals/access.js';
import type { PasskeyServiceClient } from '../identity/passkey-client.js';
import type { TeamProfilesView } from '../identity/team-profiles.js';
import type { AddOwnedTeamBusinesses } from '../identity/team-businesses.js';
import type { UsagePlan } from '../usage/kinds.js';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { matchedRoutes } from 'hono/route';
import type { PostingActor } from '../agreements/posting.js';
import { ApiError, ownedProfileConflict } from '../errors.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import type { AccountantGrantRecord, ApiKeyRecord, AuditEventInput, IntegrationProvider, LedgerStore, MembershipRecord, MembershipRole, OAuthGrantRecord, Organization, SessionRecord, UserRecord } from '../repositories/ports.js';
import { grantAudit } from '../accountants/grants.js';
import { officeClientGrant } from '../accountants/office.js';
import { ownerIsClosing } from '../access/owner-closing.js';
import { viewTouch } from '../access/view-touch.js';
import { isOAuthToken } from '../oauth/tokens.js';
import type { OAuthService } from '../oauth/service.js';
import { actsThroughMalafat, DELEGATED_PERSON_ROUTES, DELEGATED_PROFILE_PATH_ROUTES, delegatedFirm, profileIdInPath, type DelegatedVia } from './delegation.js';
import { hashApiKey, hashesMatch, parseApiKey, type ApiKeyEnvironment } from './api-key.js';
import { gatePersonLevel, gateSelectedProfile } from './billing-gate.js';
import { CLOSING_OPEN_ENDPOINTS, closingRefusal, isAccountGone } from '../accounts/closure.js';
import { assertThroughDoor, DOOR_OFF, type BarmajiyatDoor } from './barmajiyat-door.js';
import type { MoveOwnedTeams } from '../identity/team-owner-move.js';
import type { Entitlement } from '../billing/entitlement.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { hasScope, isScope, type Scope } from './scopes.js';
import { hasCapability, type PartnerCapability } from '../platform/partner-apps.js';
import { authenticatePartnerDevice, type DeviceIdentity } from '../platform/devices/auth.js';
import { isPartnerDeviceToken } from '../platform/devices/token.js';
import { DEFAULT_DEVICE_IDLE_DAYS, isDeviceSessionToken, isSamePortalOrigin, sessionCookieName, sessionDigest } from './sessions.js';
import { heldMoneyRight, moneySeeOnly, moneyStandingOf, type MoneyStanding } from './money-rights.js';
import { accountantStoreGuard, deviceStoreGuard, principalStoreGuard, seeOnlyGuard, unguarded, type OfficeWrite, type StoreGuard } from './store-guard.js';
import type { AskedReader, OpenRequestsReader } from '../document-requests/client-side.js';
import type { AnsweredRequestReader } from '../document-requests/office-news.js';
import { withOwnerTeamAccessOne } from '../firm.js';
import { firmRoleOf, roleNotPermitted, type FirmRole } from './firm-roles.js';
import { ACCOUNTANT_NOTE_ROUTES, ACCOUNTANT_READ_POSTS, ACCOUNTANT_WRITE_ROUTES, accountantMayRead, accountantMayWrite, accountantReadOnly, accountantScopes, domainOfScope, firmRecordsRefusal, firmRecordsWriteAllowed, malafatLinkOf, matrixRow, profileWriterOf, ROLE_GATED_DOMAINS, sessionScopesFor, writeRefusal, type Principal, type ProfileWriter } from './writability.js';

/**
 * Two principals on /v1 (ADR-037 decisions 3–6):
 *  - an organization API key (Malafat's backend), which implies its organization;
 *  - a user session (the hosted portal), which selects one of the user's
 *    memberships per request with X-Mutaba3a-Profile.
 * MUT-593 (ADR-254) adds a third, `delegated`: Malafat acting as one person with an OAuth token bound to one tenant.
 * It is the session path below authentication (a SessionAuth with `via` set), confined to the tenant's profile.
 * Each route declares which it accepts in its OpenAPI `security`, and
 * `authenticate()` enforces exactly that declaration.
 */
export interface ApiKeyAuth {
  kind: 'apiKey';
  organization: Organization;
  apiKey: ApiKeyRecord;
}

export interface SessionAuth {
  kind: 'session';
  organization: Organization;
  user: UserRecord;
  /** MUT-593: null on a delegated call, which has no session (see `via`). */
  session: SessionRecord | null;
  /** MUT-593 (ADR-254): set when Malafat acts as the person; the profile is then always the tenant's. */
  via: DelegatedVia | null;
  /** Effective scopes from the writability matrix's session column. */
  scopes: readonly Scope[];
  /** The selected profile's writer of record, for READ_ONLY_PROFILE. */
  writerOfRecord: ProfileWriter;
  /** MUT-1894: the profile is a firm connected to Malafat, whoever owns its money (`writerOfRecord` is null once MTB3A does). Absent = not connected. */
  malafatConnected?: boolean;
  /**
   * MUT-373 (eng review A1): the caller's role on the selected profile, from the membership that admitted them —
   * `ownsProfile` reads it. MUT-559: null for an accountant, who holds no membership (so every owner gate refuses).
   */
  membershipRole: MembershipRole | null;
  /**
   * MUT-2856 (ADR-841): set only where the person's money right changes what their role alone says (SEE, or MANAGE in
   * force); then `membershipRole` is the role everything but money reads. Ask `moneyRoleOf(auth)` for money.
   */
  money?: MoneyStanding;
  /**
   * MUT-305 (ADR-099 D1): the role that narrows this session's scopes and store guard (`firmRoleOf`): the membership's
   * role on a firm (or a firm Malafat syncs), null everywhere else and for an accountant. Null = the rules before MUT-305.
   */
  firmRole?: FirmRole | null;
  /** MUT-559 (ADR-245): how the person reaches the profile: a membership, or an accountant grant (read-only). */
  access: 'member' | 'accountant';
  /**
   * MUT-1725 (ADR-512 d5): set only on accountant access when the grant can write and ACCOUNTANT_WRITE is on: the office
   * the person writes for (its id, null for an office-of-one grant not yet keyed by an office) and its name. Absent = reads only.
   */
  writingFor?: { officeId: string | null; officeName: string | null };
  /** MUT-1176: set when a partner app's paired device calls: it acts as the owner who paired it, on its one profile, on the device routes only. */
  device?: DeviceIdentity;
}

/** MUT-2856: the role that decides owed amounts and agreements: an owner's for somebody who manages the firm's money, else the membership's. */
export const moneyRoleOf = (auth: Pick<SessionAuth, 'membershipRole' | 'money'>): MembershipRole | null => auth.money?.moneyRole ?? auth.membershipRole;

/** What every organization-scoped route can read from the context. */
export type AuthContext = ApiKeyAuth | SessionAuth;

/** MUT-434: an MCP agent acting for a person through an OAuth access token. */
export interface AgentIdentity {
  user: UserRecord;
  grant: OAuthGrantRecord;
  /** MUT-598 (ADR-254 D11): set when the agent is Malafat's connector forwarding a tool call as the person, on one tenant. */
  via?: DelegatedVia;
}

/** The signed-in person, set for every session request (including the organization-independent identity routes). */
export interface SessionIdentity {
  user: UserRecord;
  /** MUT-593: null when Malafat acts as the person (a delegated token); `via` says which tenant. */
  session: SessionRecord | null;
  via?: DelegatedVia;
}

/** The profile a partner app's service call acts on: the tenant it named, through its CONNECTED integration. */
export interface PartnerTenant {
  provider: IntegrationProvider;
  organization: Organization;
}

export type AppEnv = {
  Variables: {
    requestId: string;
    auth: AuthContext;
    identity: SessionIdentity;
    /** MUT-434: set by authenticateAgent() on /mcp only — the person, their grant and its scopes. */
    agent: AgentIdentity;
    now: () => Date;
    /** MUT-1881: set on /partner/v1/{provider}/people/* — the tenant the app named and the profile its connection holds. */
    partnerTenant: PartnerTenant;
    /** Set by authenticate(); the store guard (store-guard.ts) every repository call consults. Absent on /admin, health and sign-in. */
    storeGuard: StoreGuard;
    /** BARMAJIYAT_REQUIRED (barmajiyat-door.ts). */
    barmajiyatDoor: BarmajiyatDoor;
    /** Moves the businesses a person owns to their Barmajiyat uid in the Team service, right after a link. Null = the reconciler does it alone. */
    moveOwnedTeams: MoveOwnedTeams | null;
    /** MUT-2824: what the idempotent write's request says (idempotency.ts); absent on a route without the middleware. */
    requestFingerprint?: string;
    /** Set by the If-Match middleware on PATCH routes. */
    expectedVersion: number;
    /** MUT-361: whether the lapse gate is enforced on this server (app-shell.ts, from BILLING_GATE). */
    billingGate: boolean;
    /** MUT-710 (D10): whether the issuing gate is enforced on this server (app-shell.ts, from TWO_FACTOR_ISSUING_GATE_ENABLED). */
    twoFactorIssuingGate: boolean;
    /** MUT-736 (ADR-282): whether every business profile issues (app-shell.ts, from INVOICING_FOR_ALL); off = the operator grant decides. */
    invoicingForAll: boolean;
    /** MUT-1158 (app-shell.ts, from AGENT_ACCESS_FOR_ALL): connecting an agent is on for everyone unless the person switched it off. */
    agentAccessForAll: boolean;
    /** MUT-725 (ADR-513): issuing on Malafat firms (app-shell.ts, from MALAFAT_FIRM_ISSUING); off = 404 there, as before. */
    malafatFirmIssuing: boolean;
    /** MUT-2856 (app-shell.ts, from MALAFAT_MONEY_RIGHTS): a person's money right is read and given; off = the membership's role alone. */
    malafatMoneyRights: boolean;
    /** MUT-1738 (ADR-513 d3): set once a delegated call's Malafat step-up assertion passed (its `amr`, for the audit rows). */
    stepUp?: { amr: string[] };
    invoicingJurisdictions: readonly string[];
    /** MUT-731: a paid plan can be bought on this server now (Checkout configured): PLAN_LIMIT's `canUpgrade`. */
    planCheckout: boolean;
    /** ADR-811 (PAYMENTS_OPEN): anyone can pay here; off = a business is never made to be bought. */
    paymentsOpen: boolean;
    /** MUT-731 (Basel Q7): accounts created from this instant are offered the one-time Solo trial; null = the step is off. */
    /** MUT-1013 (RECEIPT_AI): AI receipt reading runs on this server; /v1/me's `receiptAi` and its switch read it. */
    receiptAi: boolean;
    /** MUT-580 (PARTNER_PROGRAM): the partner program runs on this server; /v1/me's `partner` reads it. */
    partnerProgram: boolean;
    /** MUT-370 (D9): whether this server offers passkeys (app-shell.ts, from WEBAUTHN_RP_ID); /v1/me's suggestion reads it. */
    passkeys: boolean;
    /** BAR-77: the passkey service client (count by uid, kill switch); null = none configured. */
    serverEventSink: ServerEvents;
    passkeyService: PasskeyServiceClient | null;
    /** MUT-474: a dev server's owned-profile cap (app-shell.ts, from QA_MAX_OWNED_PROFILES); unset = the product limit. */
    maxOwnedProfiles: number | undefined;
    /** MUT-559 (app-shell.ts, from ACCOUNTANT_ACCESS): whether /v1/me lists the person's `clients`. */
    accountantAccess: boolean;
    /** MUT-1098 (app-shell.ts, from OWNER_INVITES): whether the profile responses list `ownerInvites`. */
    ownerInvites: boolean;
    /** MUT-992 (app-shell.ts, from PAYROLL): whether /v1/me names `payroll` in features for an owner or an accountant. */
    payroll: boolean;
    /** MUT-2575 (app-shell.ts, from PAYROLL_HOURS): which filed months a person may open; null while it is off. */
    payrollHoursDesk: HoursDesk | null;
    /** MUT-1901 (app-shell.ts, from FORM_101): whether /v1/me names `form_101` beside `payroll`. */
    form101: boolean;
    /** MUT-1903 (app-shell.ts, from FORM_101_SIGNER=inApp): /v1/me names `form_101_sign_in_app`. */
    form101SignInApp: boolean;
    /** MUT-1406 (app-shell.ts, from CLIENT_IDENTITY): whether /v1/me carries `taxIdentityState` and `client_identity`. */
    clientIdentity: boolean;
    /** MUT-1060 (app-shell.ts, from BOOKS_CHECK): whether /v1/me carries `booksCheck`. */
    booksCheck: boolean;
    /** MUT-1224 (app-shell.ts, from MOMENTS_ENGINE): whether /v1/me names `moments` in features (clients use the arbiter). */
    moments: boolean;
    /**
     * MUT-509 (app.ts, from INVOICE_INBOX with OCR and attachments): who has the invoice inbox. 'off': nobody; 'granted'
     * (MUT-1294): people holding the operator's `invoice_inbox` grant; 'all' (INVOICE_INBOX_FOR_ALL): everyone. Always
     * only on profiles the inbox's gate opens.
     */
    invoiceInbox: InvoiceInboxDoor;
    /** MUT-1297 (app.ts, from INVOICE_COPIES with the inbox): the copies address is offered wherever the inbox is. */
    invoiceCopies: boolean;
    /** MUT-1240 (app-shell.ts, from SUPPORT_DESK_ENABLED): /v1/me names `support` in features. */
    supportDesk: boolean;
    /**
     * MUT-1456 (app-shell.ts, from PROJECTS_V2, ADR-475): /v1/me names `projects_v2` in features, so the portal and the
     * phone switch to projects together. The group routes (events, MUT-2470) answer either way.
     */
    projectsV2: boolean;
    /** MUT-1563 (app-shell.ts, from DOCUMENT_INQUIRIES, ADR-747): /v1/me names `document_inquiries` and list rows carry `openInquiry`. */
    documentInquiries: boolean;
    /** MUT-1589 (app-shell.ts, from DOCUMENT_ACTIONS): /v1/me names `document_actions` in features. */
    documentActions: boolean;
    /** MUT-1435 (DOCUMENT_SEND): /v1/me names `document_send` in features. */
    documentSend: boolean;
    /** MUT-1436 (DOCUMENT_SMS): /v1/me names `document_sms` in features. */
    documentSms: boolean;
    /** MUT-1489 (app-shell.ts, from REVIEW_INBOX): /v1/me names `review_inbox` in features. */
    reviewInbox: boolean;
    /** MUT-1391 (app-shell.ts, from AGENT_REVIEWS): /v1/me names `agent_reviews` in features. */
    agentReviews: boolean;
    /**
     * MUT-1606 (app-shell.ts, from BUSINESS_DETAILS, ADR-488): /v1/me names `business_details`; payment accounts and
     * profiles take and return the transfer details and the transfer answer. Off, those fields are refused (422 FEATURE_OFF) and absent.
     */
    businessDetails: boolean;
    /**
     * MUT-1853 (app-shell.ts, from TAX_DETAILS_REQUIRED, ADR-541): /v1/me names `tax_details_required`; a business
     * customer needs its number to be created (or switched to Business) and to get a tax document; a business profile's
     * tax identity gates issuing (`TAX_IDENTITY`). Off, none of it applies.
     */
    taxDetailsRequired: boolean;
    /** MUT-1988 (app-shell.ts, from SECTION_TOOLS, ADR-562): /v1/me names `section_tools`: the phone's Expenses and Income search, filters and Add tiles. */
    sectionTools: boolean;
    /** MUT-2035 (BUSINESS_TERMS, epic MUT-2025, ADR-567): /v1/me names `business_terms`: business profiles read To collect / Collected / To pay / Paid. */
    businessTerms: boolean;
    /** MUT-1322 (app-shell.ts, from WITHHOLDING_TAX, ADR-710): /v1/me names `withholding_tax`; `withholding` input is refused while off. */
    withholdingTax: boolean;
    /** BAR-69 (app-shell.ts, from TEAM_PROFILE_LIST): /v1/me's profile list merged with the Team service; null = off. */
    teamProfiles: TeamProfilesView | null;
    /** BAR-131 (same switch): makes the record of a business the person owns that started in another app; null = off. */
    addOwnedTeamBusinesses: AddOwnedTeamBusinesses | null;
    /** MUT-2305 (app-shell.ts, from CUSTOMER_FIRST_STRICT, ADR-712): the S4 refusal is on. */
    customerFirstStrict: boolean;
    /** MUT-2043 (BUSINESS_HOME, epic MUT-2041, ADR-630): /v1/me names `business_home`; the Home payload route answers. */
    businessHome: boolean;
    /** MUT-2088 (app.ts, `statementsOn`): statements are on on this deployment; the Home read carries `statements`. */
    statements: boolean;
    /** MUT-2151 (ISSUE_FIRST, epic MUT-2132, ADR-637): /v1/me names `issue_first`. */
    issueFirst: boolean;
    /** MUT-2001 (app-shell.ts, from ACCOUNTANT_REQUESTS): /v1/me names `accountant_requests`. */
    accountantRequests: boolean;
    /** MUT-1962 (app-shell.ts, from ONE_BUSINESS_IDENTITY with CLIENT_IDENTITY, ADR-554): one business identity; off, none of it. */
    oneBusinessIdentity: boolean;
    /** MUT-1443 (app-shell.ts, from CHEQUES, ADR-493): cheques; off, `/v1/cheques*` answers 404 and the `cheque` field is refused. */
    cheques: boolean;
    /** MUT-1800 (app-shell.ts, from SUPPLIER_CREDITS, ADR-529): supplier credits; off, `/v1/supplier-credits*` answers 404. */
    supplierCredits: boolean;
    /** MUT-1975 (app-shell.ts, from QUOTES, ADR-627): quotes; off, issuing or converting one is 422 FEATURE_OFF. */
    quotes: boolean;
    /** MUT-2152 (app-shell.ts, from DOCUMENT_FLOW, ADR-637): documents carry `nextSteps` and `chain`; off, both are absent. */
    documentFlow: boolean;
    /** MUT-2143 (app-shell.ts, from DELIVERY_NOTES, ADR-639): the delivery note; off, issuing one is 422 FEATURE_OFF. */
    deliveryNotes: boolean;
    /** MUT-2175 (app-shell.ts, from LINKED_PAPERS, ADR-643): bills and expenses carry `linked[]`, issued documents `papers[]`; off, they are absent. */
    linkedPapers: boolean;
    /** MUT-2136 (app-shell.ts, from CATEGORY_SETUP, ADR-648): /v1/me names `category_setup`; Get started has a `categories` step. */
    categorySetup: boolean;
    /** MUT-2007 (app-shell.ts, from SAVED_ITEMS): `saved_items` in /v1/me; its routes answer 404 while off. */
    savedItems: boolean;
    /** MUT-1515 (app-shell.ts, from BUDGET): `budget` in /v1/me; its routes answer 404 while off. */
    budget: boolean;
    /** MUT-2540 (app-shell.ts, from PORTAL_NAV): `portal_nav` in /v1/me. */
    portalNav: boolean;
    /** MUT-2510 (app-shell.ts, from PHONE_NAV, ADR-759): /v1/me names `phone_nav`. */
    phoneNav: boolean;
    /** MUT-2525 (app.ts, APPROVAL_NOTICES, ADR-767): the approval notices; a no-op while off. */
    approvalNotices: ApprovalNotices;
    /** MUT-2687 (app.ts, CLIENT_ANSWERS): the open document requests of a profile, for its owners' Home, Waiting for you and bell; unset while off. */
    clientRequests?: OpenRequestsReader;
    /** MUT-2696: whether a person may still open an answered request, for its bell row. */
    answeredRequest?: AnsweredRequestReader;
    /** MUT-1851: `document_requests` in /v1/me features. Unset while CLIENT_ANSWERS is off. */
    askedForDocuments?: AskedReader;
    /** MUT-2525 (app-shell.ts): /v1/me names `approval_notices`. */
    approvalNoticesOn: boolean;
    /** MUT-2006 (app-shell.ts, from CUSTOMER_REMINDERS): `customer_reminders` in /v1/me; its routes answer 404 while off. */
    customerReminders: boolean;
    /** MUT-2012 (app-shell.ts, from BUSINESS_PAPERS): standard business papers with expiry reminders and share links (the business paper routes, the daily sweep). */
    businessPapers: boolean;
    /** MUT-2010 (app-shell.ts, from QUOTE_ACCEPT): a customer accepts a quote on its public link (the quote link routes, `acceptance` on quotes); needs QUOTES on. */
    quoteAccept: boolean;
    /** MUT-2008 (app-shell.ts, from REPEAT_DOCUMENTS): documents repeated on a schedule (the repeat routes, REPEAT items in To issue, fromRepeat on the issue). */
    repeatDocuments: boolean;
    /** MUT-2009 (epic MUT-2005) (app-shell.ts, from CONTACT_IMPORT): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features. */
    contactImport: boolean;
    /** MUT-2211 (epic MUT-2005) (app-shell.ts, from LIST_EXPORT): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features. */
    listExport: boolean;
    /** MUT-2017 (app-shell.ts, from ISSUED_IQR, ADR-673): a newly issued document's PDF carries an iQR. */
    issuedIqr: boolean;
    /** MUT-2274 (app-shell.ts, from HOW_TO_PAY): ways to pay for everyone; off, only where the profile's owner holds the `how_to_pay` grant. */
    howToPay: boolean;
    /** MUT-2257 (app-shell.ts, from REVIEW_DESK): the accountant review desk for every reviewer; off, only with the person's `review_desk` grant. */
    reviewDesk: boolean;
    /** MUT-2322 (app-shell.ts, from COLLECTIONS): Collections, with customer reminders on for the person (collections/flag.ts). */
    collections: boolean;
    /** MUT-2314 (app-shell.ts, from ONE_PROFILE, ADR-726): /v1/me names `one_profile`. */
    oneProfile: boolean;
    /** MUT-2449 (app-shell.ts, from PERSONAL_YOU, ADR-750): /v1/me names `personal_you` and `you`; no new accountant access to You. */
    personalYou: boolean;
    /** MUT-2456 (app-shell.ts, from SAVINGS_GOALS, ADR-750): a person's goals. */
    savingsGoals: boolean;
    /** MUT-2462 (app-shell.ts, from YOUR_YEAR, ADR-777): Your year. */
    yourYear: boolean;
    /** MUT-2622 (app-shell.ts, from MONEY_IN, ADR-796): personal money in. */
    moneyIn: boolean;
    /** MUT-2452 (app-shell.ts, from OWN_WITHDRAWALS, ADR-750): Pay yourself. */
    ownWithdrawals: boolean;
    /** MUT-1288 (app-shell.ts, from GENERAL_LEDGER): /v1/me names `general_ledger` for an accountant or a Bookkeeper. */
    generalLedger: boolean;
    /** MUT-1750 (app-shell.ts, from PARTNER_APPS): apps behind the switch (Sondok) may be connected. */
    partnerApps: boolean;
    /** MUT-1662 (app-shell.ts, from WRITE_OFF, ADR-537): Won't be paid; off, the write-off routes answer 404 and /v1/me never names `write_off`. */
    writeOff: boolean;
    /** MUT-1662: the sink of the server's own analytics events (`serverEvents` in docs/analytics/events.json): a structured log line until the API has a PostHog client. */
    serverEvents: { info: (obj: object, msg: string) => void };
    /** MUT-1481 (app-shell.ts, from PAYMENT_LINES, ADR-534): several payment lines on one issued document; off, more than one is 422 PAYMENT_LINES_OFF. */
    paymentLines: boolean;
    /** MUT-1615 (app-shell.ts, from DOCUMENT_LOOK_V2): /v1/me names `document_look`; the letterhead preview PDF answers. */
    documentLook: boolean;
    /** MUT-2298 (app-shell.ts, from PAGE_LAYOUT with DOCUMENT_LOOK_V2): PUT /v1/business-brand takes `pageLayout`; /v1/me names `page_layout`. */
    pageLayout: boolean;
    /** MUT-1711 (app-shell.ts, from ACCOUNTANT_THREADS): /v1/me names `accountant_threads`, carries `accountantUnread`, and its unread count reads the threads. */
    accountantThreads: boolean;
    /** MUT-1547 (app-shell.ts, from ACCOUNTANT_OFFICE, ADR-512): client records and numbering ranges are keyed by the accountant's office. */
    accountantOffice: boolean;
    /** MUT-2869: the answer is a refusal a paid bill ends, and nothing was done (idempotency.ts). */
    refusedForNow?: boolean;
    /** MUT-1725 (app-shell.ts, from ACCOUNTANT_WRITE, ADR-512 d5): a writing grant records and amends in the client's books. */
    accountantWrite: boolean;
    /** MUT-565 (app-shell.ts, from ACCOUNTANT_PLAN): the client-books cap; off = no cap. */
    accountantPlan: AccountantPlanConfig;
    /** MUT-361: on a person-level route, each of the person's profiles' entitlements (a cross-profile read leaves LOCKED ones out). */
    personEntitlements: ReadonlyMap<string, Entitlement>;
    /**
     * MUT-2875: on a read-only business, the refusal of a write, for a route the gate lets in because it also reads
     * (READ_POSTS). Such a route writes nothing while this is set, and throws it for whatever can only write.
     */
    writeRefusal: ApiError | undefined;
    /** MUT-447: report an error a route handled itself (a partial answer), as the shell reports an unhandled one (ADR-091). */
    reportError: (err: unknown) => void;
    /** MUT-735 (ADR-281): the payer's plan, when a metered action resolved it this request; the access log's route statistics read it. */
    meterPlan: UsagePlan;
  };
};

/** MUT-593: what a route may declare; `delegated` reaches the matrix as the session it stands in for. */
export type RoutePrincipal = Principal | 'delegated' | 'device';

export interface RouteAccess {
  public: boolean;
  principals: ReadonlySet<RoutePrincipal>;
  /** From the route's `requireScope` middleware, in declaration order. */
  scopes: readonly Scope[];
}

/** Keyed `METHOD /hono/:path`, built from the OpenAPI registry so enforcement reads what the contract publishes. */
export type RouteAccessIndex = ReadonlyMap<string, RouteAccess>;

interface RouteDefinition {
  type: string;
  route?: { method: string; path: string; security?: Array<Record<string, unknown>> };
}

/** An entry of Hono's `app.routes`: each middleware and handler of a route, in order. */
interface RegisteredHandler {
  method: string;
  path: string;
  handler: unknown;
}

/**
 * Principals come from the published `security`; scopes from the tagged
 * `requireScope` middleware the route registered (the registry does not keep
 * middleware), so neither needs a second declaration.
 */
export function buildRouteAccessIndex(definitions: readonly RouteDefinition[], handlers: readonly RegisteredHandler[] = []): RouteAccessIndex {
  const scopes = new Map<string, Scope[]>();
  for (const h of handlers) {
    const scope = requiredScopeOf(h.handler);
    if (!scope) continue;
    const key = `${h.method} ${h.path}`;
    scopes.set(key, [...(scopes.get(key) ?? []), scope]);
  }
  const index = new Map<string, RouteAccess>();
  for (const def of definitions) {
    if (def.type !== 'route' || !def.route) continue;
    const security = def.route.security ?? [];
    const principals = new Set<RoutePrincipal>();
    for (const requirement of security) {
      if ('apiKey' in requirement) principals.add('apiKey');
      if ('session' in requirement) principals.add('session');
      // A device session (MUT-64) is the 'session' Principal too — same writability, different transport.
      if ('deviceSession' in requirement) principals.add('session');
      if ('delegated' in requirement) principals.add('delegated');
      if ('issuingDevice' in requirement) principals.add('device');
    }
    const key = `${def.route.method.toUpperCase()} ${def.route.path.replace(/\{([^}]+)\}/g, ':$1')}`;
    index.set(key, { public: Array.isArray(def.route.security) && security.length === 0, principals, scopes: scopes.get(key) ?? [] });
  }
  return index;
}

export interface SessionSettings {
  pepper: string;
  idleMinutes: number;
  absoluteHours: number;
  /** Secure + `__Host-` prefix; false only for plain-HTTP local development. */
  secureCookie: boolean;
  portalOrigin?: string;
  trustedProxyHops: number;
  /** MUT-326: the front door's shared secret; with it, requests that carry it are judged by PORTAL_ORIGIN and the IP it hands over. */
  frontDoorToken?: string;
  /** MUT-487 (R5/D9): the legacy forwarder's secret; requests that carry it are judged by the client IP it hands over, nothing else. */
  forwarderToken?: string;
  /** MUT-326 stage "redirect": portal page visits that bypass the front door go to the carry-over page, then the new host. */
  legacyRedirect?: boolean;
  /** MUT-64 device-session lifetime (native app bearer tokens). Defaults to 30/180 days when absent. */
  deviceIdleDays?: number;
  deviceAbsoluteDays?: number;
}

export interface AuthenticateOptions {
  store: LedgerStore;
  environment: ApiKeyEnvironment;
  rateLimiter: RateLimiter;
  sessions: SessionSettings;
  /** Resolved lazily: routes are registered after the middleware. */
  routeAccess: () => RouteAccessIndex;
  /** Session routes that act on the person, not on an organization (no X-Mutaba3a-Profile). */
  organizationIndependent: ReadonlySet<string>;
  /** MUT-559 (ACCOUNTANT_ACCESS): whether a profile shared with the person as an accountant can be selected. Absent = off. */
  accountantAccess?: boolean;
  /** MUT-565 (ACCOUNTANT_PLAN): the client-books cap selectProfile enforces on an accountant's reads. Absent = off. */
  accountantPlan?: AccountantPlanConfig;
  /** MUT-593 (MALAFAT_DELEGATION): the authorization server that issued delegated tokens; absent or off = refused. */
  delegation?: { service: OAuthService | null; on: boolean };
  /** MUT-1176 (ISSUING_DEVICES): partner apps' paired devices. Absent or off = a device token opens nothing. */
  devices?: { on: boolean; refused: (c: Context<AppEnv>, reason: string) => void };
  /** MUT-718: see AppDeps.refuseKeyMoneyWrites. */
  refuseKeyMoneyWrites?: boolean;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** lastSeenAt is written at most once a minute. */
const TOUCH_INTERVAL_MS = 60_000;

export function authenticate(options: AuthenticateOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const endpoint = endpointKey(c);
    const access = endpoint ? options.routeAccess().get(endpoint) : undefined;
    if (access?.public) return next();

    const bearer = bearerToken(c);
    const cookie = getCookie(c, sessionCookieName(options.sessions.secureCookie));
    if (bearer && cookie) {
      throw new ApiError('UNAUTHENTICATED', 'Send either an API key or a session cookie, not both', { reason: 'ambiguous_credentials' });
    }

    if (bearer) {
      // MUT-434: an agent's OAuth token opens /mcp only; refused here explicitly rather than tried as an API key.
      // MUT-593: a delegated token opens only the routes that declare `delegated`, as the person, on the tenant's profile.
      if (isOAuthToken(bearer)) {
        if (!access?.principals.has('delegated')) throw ledgerPrincipalRefusal(endpoint) ?? savingsGoalRefusal(endpoint) ?? principalNotAccepted();
        const identity = await authenticateDelegated(c, bearer, options);
        await finishSessionAuth(c, identity, endpoint, options);
        return next();
      }
      if (isDeviceSessionToken(bearer)) {
        const identity = await authenticateDeviceSessionToken(c, bearer, options);
        if (access && !access.principals.has('session')) throw await keyOnlyRefusal(c, identity, access, options.store);
        await finishSessionAuth(c, identity, endpoint, options);
        return next();
      }
      if (isPartnerDeviceToken(bearer)) {
        await authenticateDevice(c, bearer, endpoint, access, options);
        return next();
      }
      const auth = await authenticateApiKey(c, bearer, options);
      if (access && !access.principals.has('apiKey')) throw ledgerPrincipalRefusal(endpoint) ?? savingsGoalRefusal(endpoint) ?? principalNotAccepted();
      // MUT-718 (ADR-367 d5): on a firm whose members Malafat syncs, money is written as the person, not with the firm-wide key.
      if (options.refuseKeyMoneyWrites && access?.scopes.includes('payments:write') && auth.kind === 'apiKey' && auth.organization.memberSyncAt !== null) {
        throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'Money on this firm is written as the person: use the delegated token, not the firm-wide key', { reason: 'USE_PERSON_TOKEN' });
      }
      c.set('auth', auth);
      c.set('storeGuard', principalStoreGuard('apiKey', null));
      return next();
    }

    if (cookie) {
      const identity = await authenticateSession(c, cookie, options);
      if (access && !access.principals.has('session')) throw await keyOnlyRefusal(c, identity, access, options.store);
      if (!SAFE_METHODS.has(c.req.method) && !isSamePortalOrigin(c.req, options.sessions)) {
        throw new ApiError('CROSS_SITE_REQUEST', 'This request must come from the MTB3A portal itself');
      }
      await finishSessionAuth(c, identity, endpoint, options);
      return next();
    }

    throw new ApiError('UNAUTHENTICATED', 'Missing credentials: an API key (Authorization: Bearer) or a session cookie');
  };
}

/**
 * MUT-1176: a paired device's request. It is refused on every route that does not name `issuingDevice`, before anything
 * else is read; then it passes the profile's lapse gate and the owner's two-step rule (MUT-710), as the owner's own
 * request would, and reaches only the store methods its scopes need (deviceStoreGuard).
 */
async function authenticateDevice(c: Context<AppEnv>, bearer: string, endpoint: string | null, access: RouteAccess | undefined, options: AuthenticateOptions): Promise<void> {
  if (access && !access.principals.has('device')) throw ledgerPrincipalRefusal(endpoint) ?? savingsGoalRefusal(endpoint) ?? principalNotAccepted();
  const { store } = options;
  const auth = await verifiedDevice(c, bearer, options);
  c.set('identity', { user: auth.user, session: null });
  c.set('auth', auth);
  if (endpoint && c.get('billingGate') === true) await gateSelectedProfile(c, auth, endpoint, store);
  await store.partnerDevices.touch(auth.device.id, c.get('now')());
  c.set('storeGuard', deviceStoreGuard(auth.device.scopes));
}

/** The device token itself: what it stands on, its request rate and the owner's two-step rule. The same on /v1 and the partner door. */
async function verifiedDevice(c: Context<AppEnv>, bearer: string, options: Pick<AuthenticateOptions, 'store' | 'environment' | 'rateLimiter' | 'devices'> & { sessions: Pick<SessionSettings, 'pepper'> }): Promise<SessionAuth & { device: DeviceIdentity }> {
  const { store } = options;
  let auth: SessionAuth & { device: DeviceIdentity };
  try {
    auth = await authenticatePartnerDevice(c, bearer, { store, environment: options.environment, pepper: options.sessions.pepper, on: options.devices?.on === true });
  } catch (err) {
    if (err instanceof ApiError) options.devices?.refused(c, String((err.details as { reason?: string } | undefined)?.reason ?? err.code));
    throw err;
  }
  await enforceRateLimit(c, options.rateLimiter, `partner-device:${auth.device.id}`, c.get('now')(), 'Too many requests from this device');
  if (c.get('twoFactorIssuingGate') === true && !(await store.twoFactor.get(auth.user.id))) {
    throw new ApiError('TWO_FACTOR_SETUP_REQUIRED', 'The owner must turn on two-step sign-in before this device works', { enrolled: false, reason: 'OWNER_TWO_STEP_REQUIRED' });
  }
  return auth;
}

/**
 * The tail shared by a cookie session and a device-session bearer token once
 * the credential itself has verified (MUT-64): name the signed-in person,
 * select the organization a profile-scoped route needs, and set the store
 * guard. CSRF/same-origin enforcement is NOT here — it's cookie-only and stays
 * inline in the cookie branch above, since a device bearer has no comparable
 * signal to check.
 */
async function finishSessionAuth(c: Context<AppEnv>, identity: SessionIdentity, endpoint: string | null, options: AuthenticateOptions): Promise<void> {
  c.set('identity', identity);
  // MUT-333 (D3): a closing account reaches only Me, Keep my account and sign-out, before any profile or gate.
  const closure = identity.user.closure;
  if (closure && endpoint && !CLOSING_OPEN_ENDPOINTS.has(endpoint)) throw closingRefusal(closure);
  // Basel, 2026-12-30: no Barmajiyat account, no MTB3A. After the closure rule; Malafat's delegated token has no session and is not asked.
  if (identity.session && endpoint) await assertThroughDoor(c, c.get('barmajiyatDoor') ?? DOOR_OFF, options.store, identity.user, identity.session, endpoint);
  if (identity.via && endpoint && options.organizationIndependent.has(endpoint)) assertDelegatedPersonRoute(c, identity.via, endpoint);
  let profileWriter: ProfileWriter = null;
  // MUT-361 (ADR-181): the lapse gate, before any route work. An unmatched route (null endpoint) is never gated: its 404 answers.
  const gated = c.get('billingGate') === true;
  let grant: AccountantGrantRecord | null = null;
  let firmRole: FirmRole | null = null;
  let viaMalafat = false;
  let officeWrite: OfficeWrite | null = null;
  // MUT-2856: the role money asks about (MANAGE answers as an owner there), and whether the selected profile is only seen.
  let moneyRole: MembershipRole | null | undefined;
  let seesOnly = false;
  if (endpoint && !options.organizationIndependent.has(endpoint)) {
    const selected = await selectProfile(c, identity, options);
    const { auth } = selected;
    if (selected.grant) officeWrite = officeWriteOf(auth, selected.grant, identity.user.id);
    grant = selected.grant;
    c.set('auth', auth);
    profileWriter = auth.writerOfRecord;
    moneyRole = moneyRoleOf(auth);
    seesOnly = auth.money?.readOnly === true;
    firmRole = auth.firmRole ?? null;
    viaMalafat = actsThroughMalafat(identity.via, auth.malafatConnected === true);
    // MUT-2856: as an accountant's, a write by somebody who only sees the money is refused before anything else, whatever route it names.
    if (seesOnly && !isRead(c.req.method, endpoint)) throw moneySeeOnly();
    // MUT-559: an accountant's request is refused before the lapse gate, so a write is always 403, never 402.
    if (grant) assertAccountantMayCall(c.req.method, endpoint, options.routeAccess().get(endpoint), auth.writingFor ? auth.scopes : null);
    // MUT-565 (ADR-251): then the Accountant plan's door, still before any read of the client's records.
    if (grant) await assertClientReadable(options.store, options.accountantPlan, grant, identity.user.id, c.get('now')());
    if (gated) await gateSelectedProfile(c, auth, endpoint, options.store);
    if (grant) await touchAccountantView(c, options.store, grant, identity.user.id);
  } else if (endpoint && gated) {
    await gatePersonLevel(c, identity, endpoint, options.store);
  }
  if (grant) return c.set('storeGuard', accountantStoreGuard(officeWrite));
  const own = principalStoreGuard('session', profileWriter, firmRole ? { role: firmRole, userId: identity.user.id } : null, moneyRole, viaMalafat);
  c.set('storeGuard', seeOnlyGuard(own, { selected: seesOnly, profileIds: await seenOnlyProfiles(c, endpoint, identity.user.id, options.store) }));
}

/** A request that changes nothing: GET and HEAD, and the few reads that are POSTs. */
const isRead = (method: string, endpoint: string): boolean => method === 'GET' || method === 'HEAD' || ACCOUNTANT_READ_POSTS.has(endpoint);

/** MUT-2856: the profiles whose money the person only sees, for a write that names none or another one. No read while the switch is off. */
async function seenOnlyProfiles(c: Context<AppEnv>, endpoint: string | null, userId: string, store: LedgerStore): Promise<ReadonlySet<string>> {
  if (!c.get('malafatMoneyRights') || !endpoint || isRead(c.req.method, endpoint)) return new Set();
  return new Set((await store.memberships.listByUser(userId)).filter((m) => heldMoneyRight(m) === 'SEE').map((m) => m.organizationId));
}

/**
 * MUT-593 (ADR-254 D9): a route that names no profile in X-Mutaba3a-Profile is open to a delegated token only when it
 * stays inside the tenant: `/v1/me` (filtered), or an owner route whose path names the tenant's profile. Any other
 * person-level route (the cross-profile feed, inbox, billing, sessions) is refused even if it declared `delegated`.
 */
function assertDelegatedPersonRoute(c: Context<AppEnv>, via: DelegatedVia, endpoint: string): void {
  if (DELEGATED_PERSON_ROUTES.has(endpoint)) return;
  if (DELEGATED_PROFILE_PATH_ROUTES.has(endpoint)) {
    if (profileIdInPath(c.req.path) === via.organizationId) return;
    throw new ApiError('NOT_FOUND', 'Profile not found', { reason: 'PROFILE_NOT_FOUND' });
  }
  throw principalNotAccepted();
}

/**
 * MUT-593 (ADR-254 §4.2, §4.7): a delegated token, every request, uncached — delegation on; a live grant bound to
 * `/v1` and to one tenant; its client confidential and not disabled; an ACTIVE person whose account isn't gone; the
 * tenant's integration CONNECTED with the operator's switch on. Any miss is 401 `delegation_ended`, so Malafat asks
 * the person to reconnect. Each revocation in §4.7 ends access here on the next call even if its revoke were missed.
 */
async function authenticateDelegated(c: Context<AppEnv>, bearer: string, options: AuthenticateOptions): Promise<SessionIdentity> {
  const { store } = options;
  const service = options.delegation?.on ? options.delegation.service : null;
  const now = c.get('now')();
  const found = service ? await service.authenticateAccess(bearer, now, service.v1Resource) : null;
  const grant = found?.grant;
  if (!grant?.tenantId) throw delegationEnded();
  const client = await store.oauth.findClient(grant.clientId);
  if (client?.kind !== 'CONFIDENTIAL' || client.disabledAt) throw delegationEnded();
  const user = await store.users.getById(grant.userId);
  if (!user || user.status !== 'ACTIVE' || isAccountGone(user.closure, now)) throw delegationEnded();
  const firm = await delegatedFirm(store, grant.tenantId, client.provider);
  if (!firm) throw delegationEnded();
  await enforceRateLimit(c, options.rateLimiter, `delegated:${grant.id}`, now, 'Too many requests for this connection');
  if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS) await store.oauth.touchGrant(grant.id, now);
  return { user, session: null, via: { clientId: client.id, grantId: grant.id, tenantId: grant.tenantId, organizationId: firm.organizationId, scopes: grant.scopes, provider: firm.provider } };
}

function delegationEnded(): ApiError {
  return new ApiError('UNAUTHENTICATED', 'This connection has ended; reconnect MTB3A from Malafat', { reason: 'delegation_ended' });
}

/**
 * MUT-559 (ADR-245): the first two refusal layers for an accountant, before any route work. Layer 1, the method gate:
 * only GET and HEAD, which also covers writes no scope guards (income, inbox filing, previews). Layer 2 (D1), the
 * derived allowlist: a GET whose `requireScope` tags are all the accountant's, and at least one; an untagged GET (the
 * records export) is refused, and so are the few ACCOUNTANT_EXCLUDED_ROUTES. The third layer is the store guard (accountantStoreGuard).
 */
function assertAccountantMayCall(method: string, endpoint: string, access: RouteAccess | undefined, writeScopes: readonly Scope[] | null): void {
  const reads = isRead(method, endpoint);
  // MUT-1725 (ADR-512 d5): a writing office passes the same gate for a write whose every tag it holds (writability.ts).
  if (!reads) {
    // MUT-1599: internal notes, any grant (read or write), under the same derived scope check as a GET.
    if (ACCOUNTANT_NOTE_ROUTES.has(endpoint) && access && accountantMayRead(endpoint, access.scopes)) return;
    if (writeScopes && accountantMayWrite(endpoint, access?.scopes ?? [], writeScopes)) return;
    throw accountantReadOnly();
  }
  if (writeScopes && ACCOUNTANT_WRITE_ROUTES.has(endpoint)) return;
  if (!access || !accountantMayRead(endpoint, access.scopes)) throw accountantReadOnly();
}

/** MUT-1725: what the accountant store guard needs to let a writing office write, and to stamp what it wrote; null = reads only. */
function officeWriteOf(auth: SessionAuth, grant: AccountantGrantRecord, userId: string): OfficeWrite | null {
  return auth.writingFor ? { profileWriter: auth.writerOfRecord, clientId: grant.organizationId, officeId: auth.writingFor.officeId, userId, grantId: grant.id } : null;
}

/**
 * MUT-565 (ADR-251, P4) was the Accountant plan's door on every accountant read: past the free client books, 402
 * ACCOUNTANT_PLAN_REQUIRED. MUT-1724 retires the cap; kept as a no-op until its callers are removed (MUT-1742).
 */
// MUT-1724 (ADR-512 §13.2, retires ADR-251 d3/d4): client books are never capped, so every client book is readable.
// The callers' signature stays until they go (MUT-1742).
export const assertClientReadable: (store: LedgerStore, config: AccountantPlanConfig | undefined, grant: AccountantGrantRecord, userId: string, now: Date) => Promise<void> = async () => {};

/**
 * MUT-1548 (ADR-512 d4, design §15.4): with ACCOUNTANT_OFFICE on and an office on the grant, the client's audit names
 * the office, never the person; the office's own audit keeps who it was. Otherwise the person, as before.
 */
function viewAudit(grant: AccountantGrantRecord, userId: string, requestId: string | null, officeOn: boolean): AuditEventInput[] {
  const own = grantAudit(grant, 'accountant.viewed', userId, requestId);
  if (!officeOn || !grant.officeOrganizationId) return [own];
  return [
    { ...own, actorId: null, metadata: { officeOrganizationId: grant.officeOrganizationId } },
    { ...own, organizationId: grant.officeOrganizationId, metadata: { clientProfileId: grant.organizationId } },
  ];
}

/**
 * MUT-559: `lastViewedAt` at most once an hour per grant, and an `accountant.viewed` audit row the first time each UTC
 * day, on the store beneath the guard (the base store authenticate() holds), like the session touch.
 */
async function touchAccountantView(c: Context<AppEnv>, store: LedgerStore, grant: AccountantGrantRecord, userId: string): Promise<void> {
  const now = c.get('now')();
  const { touch, firstOfDay } = viewTouch(grant.lastViewedAt, now);
  if (!touch) return;
  await store.accountantGrants.touchViewed({ grantId: grant.id, at: now, audit: firstOfDay ? viewAudit(grant, userId, c.get('requestId'), c.get('accountantOffice') ?? false) : [] });
}

/**
 * Bearer API-key authentication (plan §13.2: validity, scope, organization,
 * revocation, environment — in that order, every request, uncached).
 * Failure modes are distinct codes so Malafat can tell a Partner exactly what
 * happened (UX brief D13). Scope is checked per route by `requireScope`.
 */
async function authenticateApiKey(c: Context<AppEnv>, presented: string, options: AuthenticateOptions): Promise<ApiKeyAuth> {
  const parsed = parseApiKey(presented);
  if (!parsed) throw new ApiError('INVALID_API_KEY', 'The API key is malformed');

  if (parsed.environment !== options.environment) {
    throw new ApiError(
      'API_KEY_ENVIRONMENT_MISMATCH',
      `This deployment accepts "${options.environment}" keys; the presented key is "${parsed.environment}"`,
    );
  }

  const record = await options.store.apiKeys.findByPrefix(parsed.prefix);
  if (!record || !hashesMatch(record.keyHash, hashApiKey(presented))) {
    throw new ApiError('INVALID_API_KEY', 'The API key is not recognised');
  }

  const now = c.get('now')();
  if (record.revokedAt) throw new ApiError('API_KEY_REVOKED', 'The API key has been revoked');
  if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) {
    throw new ApiError('API_KEY_EXPIRED', 'The API key has expired');
  }

  const organization = await options.store.organizations.getById(record.organizationId);
  if (!organization) throw new ApiError('INVALID_API_KEY', 'The API key is not attached to an organization');
  // MUT-120/182: no key is ever issued for a profile a person owns (admin.ts); one that exists anyway reaches nothing —
  // which is also what keeps such a profile from ever being bound to Malafat (/v1/integration/bind takes a key).
  if (profileOwnerOf(organization)) throw ownedProfileConflict(organization, 'A profile a person owns cannot be reached with an API key');

  await enforceRateLimit(c, options.rateLimiter, record.id, now, 'Too many requests for this API key');
  await options.store.apiKeys.touchLastUsed(record.id, now);
  return { kind: 'apiKey', organization, apiKey: record };
}

/** A session is valid while unrevoked, inside both deadlines, and its user is ACTIVE with no password change since it began. */
async function authenticateSession(c: Context<AppEnv>, token: string, options: AuthenticateOptions): Promise<SessionIdentity> {
  const { store, sessions: settings } = options;
  const digest = sessionDigest(settings.pepper, token);
  return validateSessionRecord(c, store, digest, options.rateLimiter, 'session', settings.idleMinutes * 60_000);
}

/** The device-session bearer equivalent of authenticateSession (MUT-64): same validity rule, device-length idle window. */
async function authenticateDeviceSessionToken(c: Context<AppEnv>, token: string, options: AuthenticateOptions): Promise<SessionIdentity> {
  const { store, sessions: settings } = options;
  const digest = sessionDigest(settings.pepper, token);
  const idleMs = (settings.deviceIdleDays ?? DEFAULT_DEVICE_IDLE_DAYS) * 86_400_000;
  return validateSessionRecord(c, store, digest, options.rateLimiter, 'device-session', idleMs);
}

/**
 * Shared by a cookie session and a device-session token: valid while
 * unrevoked, inside both deadlines, and its user is ACTIVE with no password
 * change since the session last proved the password (sign-in, or MUT-237's
 * own change, which re-stamps only the session that made it). `rateLimitPrefix` keeps the two kinds'
 * per-session rate-limit buckets separate; `idleMs` is the caller's idle
 * window (cookie minutes vs. device days) for the touch recompute.
 */
async function validateSessionRecord(
  c: Context<AppEnv>,
  store: LedgerStore,
  digest: string,
  rateLimiter: RateLimiter,
  rateLimitPrefix: string,
  idleMs: number,
): Promise<SessionIdentity> {
  const now = c.get('now')();
  const session = await store.sessions.findByDigest(digest);
  if (
    !session ||
    !hashesMatch(session.tokenDigest, digest) ||
    session.revokedAt ||
    now.getTime() >= session.idleExpiresAt.getTime() ||
    now.getTime() >= session.absoluteExpiresAt.getTime()
  ) {
    throw sessionExpired();
  }

  const user = await store.users.getById(session.userId);
  // MUT-333 (D5): past its deadline, or claimed by the hard delete, a closed account keeps no session.
  if (!user || user.status !== 'ACTIVE' || isAccountGone(user.closure, now)) {
    await store.sessions.revoke(session.id, 'account_changed', now);
    throw sessionExpired();
  }
  const verified = await verifiedSincePasswordChange(store, session, digest, user, now);

  await enforceRateLimit(c, rateLimiter, `${rateLimitPrefix}:${verified.id}`, now, 'Too many requests for this session');
  if (now.getTime() - verified.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    const idleExpiresAt = new Date(Math.min(now.getTime() + idleMs, verified.absoluteExpiresAt.getTime()));
    await store.sessions.touch(verified.id, now, idleExpiresAt);
  }
  return { user, session: verified };
}

/**
 * A session verified before the person's last password change is revoked (MUT-237). But the session and the person
 * are two reads: this session's own change may have committed between them, and it stamps the kept session in the
 * same transaction that moves `passwordChangedAt`. So a session that looks stale is read once more, and revoked only
 * if it still is: a concurrent request never signs out the device that just changed the password (MUT-238 review).
 */
async function verifiedSincePasswordChange(store: LedgerStore, session: SessionRecord, digest: string, user: UserRecord, now: Date): Promise<SessionRecord> {
  const isStale = (s: SessionRecord) => user.passwordChangedAt.getTime() > s.credentialsVerifiedAt.getTime();
  if (!isStale(session)) return session;
  const fresh = await store.sessions.findByDigest(digest);
  if (fresh && !fresh.revokedAt && !isStale(fresh)) return fresh;
  await store.sessions.revoke(session.id, 'account_changed', now);
  throw sessionExpired();
}

/**
 * ADR-025 §2 as amended by ADR-037: a session names one of its memberships; anything else is indistinguishable from
 * absent. MUT-559 (ADR-245): the one place accountant access is added. Only when the membership lookup misses, and
 * only with ACCOUNTANT_ACCESS on, an ACTIVE grant on the named profile admits the person as its accountant: read-only
 * scopes, no membership role. A revoked or left grant is the same 404 as a profile that was never theirs.
 */
async function selectProfile(c: Context<AppEnv>, identity: SessionIdentity, options: AuthenticateOptions): Promise<{ auth: SessionAuth; grant: AccountantGrantRecord | null }> {
  const { store } = options;
  if (!c.req.header('x-mutaba3a-profile')) {
    throw new ApiError('VALIDATION_FAILED', 'Name the profile to act on in the X-Mutaba3a-Profile header', { reason: 'PROFILE_REQUIRED' });
  }
  const named = await namedMembership(c, identity, store);
  // MUT-593 (ADR-254 D9): a delegated call reaches only the tenant's profile; any other, the person's own included,
  // is the same 404 as a profile that was never theirs. No accountant fallback either.
  if (identity.via && named?.organization.id !== identity.via.organizationId) throw new ApiError('NOT_FOUND', 'Profile not found', { reason: 'PROFILE_NOT_FOUND' });
  if (named) {
    const { membership } = named;
    // MUT-959: the owner's `team_access`, read once for the request (firm.ts `teamFeaturesOn`).
    const organization = await withOwnerTeamAccessOne(store, named.organization);
    const { connected: malafatConnected, writer: writerOfRecord } = await malafatLinkOf(store, organization.id);
    // MUT-2856: what the person's money right makes of their role here, read from this membership on every call.
    const money = moneyStandingOf(membership, { on: c.get('malafatMoneyRights') === true, malafatConnected });
    const firmRole = firmRoleOf(organization, money.role);
    const scopes = sessionScopesFor(writerOfRecord, firmRole, money.moneyRole, actsThroughMalafat(identity.via, malafatConnected));
    const auth: SessionAuth = {
      kind: 'session',
      organization,
      user: identity.user,
      session: identity.session,
      via: identity.via ?? null,
      scopes: money.readOnly ? scopes.filter((s) => s.endsWith(':read')) : scopes,
      writerOfRecord,
      malafatConnected,
      membershipRole: money.role,
      ...(money.readOnly || money.manages ? { money } : {}),
      firmRole,
      access: 'member',
    };
    return { auth, grant: null };
  }
  const client = options.accountantAccess ? await namedClient(c, identity, store) : null;
  // MUT-374 D6: the reason tells a client the named profile itself is gone for this person (left, removed, never
  // theirs), not a record under it, so the phone re-reads /v1/me and drops it.
  if (!client) throw new ApiError('NOT_FOUND', 'Profile not found', { reason: 'PROFILE_NOT_FOUND' });
  const { grant } = client;
  // MUT-1725: the client owner's `team_access` too, so a writing office meets the same team gates (month close) as the owner.
  const organization = await withOwnerTeamAccessOne(store, client.organization);
  const { connected: malafatConnected, writer: writerOfRecord } = await malafatLinkOf(store, organization.id);
  // MUT-1725 (ADR-512 d5): a grant that can write, with ACCOUNTANT_WRITE on, adds the write scopes of the allowlisted areas.
  const writing = c.get('accountantWrite') === true && grant.canWrite;
  const writingFor = writing ? await officeNamed(store, grant.officeOrganizationId) : null;
  const auth: SessionAuth = {
    kind: 'session',
    organization,
    user: identity.user,
    session: identity.session,
    via: null,
    scopes: accountantScopes(writing ? { profileWriter: writerOfRecord } : null),
    writerOfRecord,
    malafatConnected,
    membershipRole: null,
    access: 'accountant',
    ...(writingFor ? { writingFor } : {}),
  };
  return { auth, grant };
}

/** MUT-1725: the office a writing grant writes for, by id and name (one read; none for a grant not keyed by an office yet). */
async function officeNamed(store: LedgerStore, officeId: string | null): Promise<{ officeId: string | null; officeName: string | null }> {
  const office = officeId ? await store.organizations.getById(officeId) : null;
  return { officeId: office?.id ?? null, officeName: office?.name ?? null };
}

/**
 * MUT-559: the named profile, when the person holds an ACTIVE accountant grant on it. One indexed read. MUT-575
 * (ADR-249): and its owner isn't closing their account (one user read), the rule share links follow: a closing owner's
 * profile is the same 404 as a revoked one, until they keep their account.
 */
async function namedClient(c: Context<AppEnv>, identity: SessionIdentity, store: LedgerStore): Promise<{ organization: Organization; grant: AccountantGrantRecord } | null> {
  const requested = c.req.header('x-mutaba3a-profile');
  return requested && UUID_RE.test(requested) ? clientAccess(store, identity.user.id, requested, c.get('accountantOffice') ?? false) : null;
}

async function namedMembership(c: Context<AppEnv>, identity: SessionIdentity, store: LedgerStore): Promise<{ organization: Organization; membership: MembershipRecord } | null> {
  const requested = c.req.header('x-mutaba3a-profile');
  return requested && UUID_RE.test(requested) ? memberAccess(store, identity.user.id, requested) : null;
}

async function memberAccess(store: LedgerStore, userId: string, organizationId: string): Promise<{ organization: Organization; membership: MembershipRecord } | null> {
  const membership = await store.memberships.find(userId, organizationId);
  const organization = membership ? await store.organizations.getById(membership.organizationId) : null;
  return organization && membership ? { organization, membership } : null;
}

/**
 * An ACTIVE grant on the profile, and (MUT-575, ADR-249) its owner not closing their account. Here, not in
 * namedClient, so every request and the period download's mint and stream re-check (MUT-314) apply the same rule.
 */
async function clientAccess(store: LedgerStore, userId: string, organizationId: string, officeOn: boolean): Promise<{ organization: Organization; grant: AccountantGrantRecord } | null> {
  // MUT-1548 (ADR-512 d4): with ACCOUNTANT_OFFICE on, through the office the person works in (accountants/office.ts).
  const grant = officeOn ? await officeClientGrant(store, userId, organizationId) : await store.accountantGrants.findActive(userId, organizationId);
  const organization = grant ? await store.organizations.getById(grant.organizationId) : null;
  if (!organization || !grant || (await ownerIsClosing(store, organization))) return null;
  return { organization, grant };
}

/** How a person reaches a profile: a membership, or (with accountant access on) an ACTIVE accountant grant. */
export type ProfileAccess =
  | { access: 'member'; organization: Organization; membership: MembershipRecord }
  | { access: 'accountant'; organization: Organization; grant: AccountantGrantRecord };

/**
 * MUT-314 (ADR-248): selectProfile's rule without the header: a membership first, else (only with ACCOUNTANT_ACCESS
 * on) an ACTIVE grant; null when neither. Every profile-scoped request and the period download's stream re-check
 * share it, so a revoke between a download's mint and its stream wins (D5).
 */
export async function resolveProfileAccess(store: LedgerStore, userId: string, organizationId: string, options: { accountantAccess?: boolean; accountantOffice?: boolean }): Promise<ProfileAccess | null> {
  if (!UUID_RE.test(organizationId)) return null;
  const member = await memberAccess(store, userId, organizationId);
  if (member) return { access: 'member', ...member };
  const client = options.accountantAccess ? await clientAccess(store, userId, organizationId, options.accountantOffice ?? false) : null;
  return client ? { access: 'accountant', ...client } : null;
}

/**
 * hosted-portal.md §5 layer 2: a session on a key-only route that writes a
 * domain Malafat owns is told the profile is read-only; any other key-only
 * route was never the session's to use. The writer of record is resolved only
 * for a member organization, so the refusal says nothing about anyone else's.
 */
async function keyOnlyRefusal(c: Context<AppEnv>, identity: SessionIdentity, access: RouteAccess, store: LedgerStore): Promise<ApiError> {
  const domain = access.scopes
    .filter((s) => s.endsWith(':write'))
    .map(domainOfScope)
    .find((d) => d !== undefined && matrixRow(d).writerOfRecord === 'MALAFAT');
  if (!domain) return principalNotAccepted();
  const named = await namedMembership(c, identity, store);
  return writeRefusal(domain, named ? await profileWriterOf(store, named.organization.id) : null);
}

async function enforceRateLimit(c: Context<AppEnv>, limiter: RateLimiter, key: string, now: Date, message: string): Promise<void> {
  const decision = await limiter.check(key, now);
  c.header('X-RateLimit-Limit', String(decision.limit));
  c.header('X-RateLimit-Remaining', String(decision.remaining));
  if (!decision.allowed) {
    c.header('Retry-After', String(decision.retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', message, { retryAfterSeconds: decision.retryAfterSeconds });
  }
}

/**
 * MUT-870 (TD-177): after `requireScope('customers:write' | 'projects:write')`, the firm rule on a writer-null profile:
 * a member who neither owns it nor holds a firm role that writes them is refused (writability.ts `firmRecordsWriteAllowed`). API keys,
 * accountants, Malafat acting as the person and profiles with a writer of record pass untouched.
 */
export function requireFirmRecordsWriter(domain: 'customers' | 'projects'): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (auth.kind === 'session' && auth.access === 'member' && auth.via === null && auth.writerOfRecord === null && !firmRecordsWriteAllowed(auth.organization, auth.user.id, auth.membershipRole, auth.firmRole ?? null)) {
      throw firmRecordsRefusal(domain, auth.membershipRole);
    }
    await next();
  };
}

const REQUIRED_SCOPE = Symbol('requiredScope');

/**
 * What the caller holds toward `scope`. A device holds its own scopes, never its owner's (MUT-1176). An app acting for a
 * person holds the person's, except the suite's own (`entitlements:*`), which the person must have granted by name (MUT-1752).
 */
function grantedScopesOf(auth: AuthContext, scope: Scope): readonly string[] {
  if (auth.kind === 'apiKey') return auth.apiKey.scopes;
  if (auth.device) return auth.device.scopes;
  if (auth.via && scope.startsWith('entitlements:')) return auth.via.scopes;
  return auth.scopes;
}

/** The scope a `requireScope` middleware enforces, or undefined for any other handler. */
export function requiredScopeOf(handler: unknown): Scope | undefined {
  const scope: unknown = typeof handler === 'function' ? (handler as unknown as Record<symbol, unknown>)[REQUIRED_SCOPE] : undefined;
  return typeof scope === 'string' && isScope(scope) ? scope : undefined;
}

/**
 * The per-route scope check. Tagged with its scope so buildRouteAccessIndex
 * can read every route's requirement. A session lacking a write the matrix
 * gives Malafat is told the profile is read-only, not that a scope is missing
 * (hosted-portal.md §5 layer 1).
 */
export function requireScope(scope: Scope): MiddlewareHandler<AppEnv> {
  const middleware: MiddlewareHandler<AppEnv> = async (c, next) => {
    const auth = c.get('auth');
    const granted = grantedScopesOf(auth, scope);
    if (!hasScope(granted, scope)) {
      const domain = domainOfScope(scope);
      // MUT-1176, MUT-1752: a scope the credential itself lacks; nobody's role or profile took it away.
      if (auth.kind === 'session' && granted !== auth.scopes) throw new ApiError('INSUFFICIENT_SCOPE', `This operation requires the "${scope}" scope`, { required: scope, granted });
      // MUT-712: money on a Malafat firm is refused by role, and says which.
      if (auth.kind === 'session' && scope.endsWith(':write') && domain && auth.writerOfRecord === 'MALAFAT' && ROLE_GATED_DOMAINS.has(domain)) {
        throw writeRefusal(domain, auth.writerOfRecord, auth.membershipRole);
      }
      // MUT-305 (R3): the profile would allow it; the member's firm role takes it away. A refusal the profile makes
      // itself falls through to READ_ONLY_PROFILE below, as before.
      // MUT-725 (ADR-513 d2): on a Malafat firm issuing is decided by one row, and the refusal names it as the apps read it.
      if (auth.kind === 'session' && domain === 'issuing' && auth.firmRole && auth.organization.memberSyncAt !== null && c.get('malafatFirmIssuing')) {
        throw new ApiError('READ_ONLY_PROFILE', 'Your role on this firm does not issue documents', { reason: 'ROLE', domain, role: auth.firmRole });
      }
      if (auth.kind === 'session' && auth.firmRole && domain && sessionScopesFor(auth.writerOfRecord, null, auth.membershipRole, actsThroughMalafat(auth.via, auth.malafatConnected === true)).includes(scope)) {
        throw roleNotPermitted(auth.firmRole, { domain });
      }
      if (auth.kind === 'session' && scope.endsWith(':write') && domain && matrixRow(domain).writerOfRecord === 'MALAFAT') {
        throw writeRefusal(domain, auth.writerOfRecord);
      }
      throw new ApiError('INSUFFICIENT_SCOPE', `This operation requires the "${scope}" scope`, {
        required: scope,
        granted,
      });
    }
    await next();
  };
  return Object.assign(middleware, { [REQUIRED_SCOPE]: scope });
}

/**
 * MUT-201: `requireScope` for an API key on a route that is organization-independent for a session (no profile is
 * selected, so no session scopes exist there): an API key needs `scope`, a session passes and the handler scopes the
 * read to the person itself. Tagged like `requireScope`, so the route access index still names the key's scope.
 */
export function requireKeyScope(scope: Scope): MiddlewareHandler<AppEnv> {
  const forKey = requireScope(scope);
  const middleware: MiddlewareHandler<AppEnv> = async (c, next) => (c.get('auth')?.kind === 'apiKey' ? forKey(c, next) : next());
  return Object.assign(middleware, { [REQUIRED_SCOPE]: scope });
}

/** Structural view of a route context, so helpers accept any route's typed Context. */
interface AuthReader {
  get(key: 'auth'): AuthContext;
  get(key: 'requestId'): string;
}

/**
 * For handlers of key-only routes. authenticate() already refused a session
 * there; this narrows the type and refuses again if a route is ever mis-declared.
 */
export function keyAuth(c: AuthReader): ApiKeyAuth {
  const auth = c.get('auth');
  if (auth.kind !== 'apiKey') throw principalNotAccepted();
  return auth;
}

/**
 * MUT-1750 (ADR-518): a key-held route only some apps have. The app is the key's own, never one the request names.
 * Runs after `requireScope`.
 */
export function requireCapability(capability: PartnerCapability): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const { apiKey } = keyAuth(c);
    if (!hasCapability(apiKey.provider, capability)) throw new ApiError('CAPABILITY_NOT_ALLOWED', 'This operation is not part of this app’s integration', { capability, provider: apiKey.provider });
    await next();
  };
}

/**
 * MUT-593: the person and their own session, for a route only a session reaches (sign-out, password, passkeys,
 * closure, the operator console). A delegated call has no session and none of these routes declares it; if one ever
 * got here it is refused, not handed a null.
 */
export function personSession(c: Context<AppEnv>): { user: UserRecord; session: SessionRecord } {
  const { user, session } = c.get('identity');
  if (!session) throw principalNotAccepted();
  return { user, session };
}

/** For handlers of session-only routes (MUT-42): the mirror of keyAuth. */
/** MUT-1294: who the invoice inbox opens for (AppEnv's `invoiceInbox`). */
export type InvoiceInboxDoor = 'off' | 'granted' | 'all';

export function sessionAuth(c: AuthReader): SessionAuth {
  const auth = c.get('auth');
  if (auth.kind !== 'session') throw principalNotAccepted();
  return auth;
}

/**
 * Who lazy posting is attributed to (ADR-037 decision 8): the calling key for
 * Malafat, SYSTEM for a session — catching up due items is the reconcile job's
 * work done early, not the person writing the ledger.
 */
export function postingActorOf(c: AuthReader): PostingActor {
  return postingActorFor(c.get('auth'), c.get('requestId'));
}

function postingActorFor(auth: AuthContext, requestId: string): PostingActor {
  return auth.kind === 'apiKey' ? { actorType: 'API_KEY', actorId: auth.apiKey.id, requestId } : { actorType: 'SYSTEM', actorId: null, requestId };
}

/** The real caller behind a request, for an audit row (MUT-65: unlike postingActorOf, never SYSTEM — this is for a write the caller actually asked for, not lazy catch-up). */
export interface AuditActor {
  actorType: 'API_KEY' | 'USER';
  actorId: string;
}

/**
 * Who to credit a write to when a route accepts both principals (MUT-65:
 * `POST /v1/customers`, `POST /v1/projects`, now reachable by a session too).
 * Mirrors `postingActorOf`'s shape for the two principals that write on
 * request, rather than the lazy-posting SYSTEM case.
 */
export function actorOf(c: AuthReader): AuditActor {
  const auth = c.get('auth');
  return auth.kind === 'apiKey' ? { actorType: 'API_KEY', actorId: auth.apiKey.id } : { actorType: 'USER', actorId: auth.user.id };
}

/**
 * MUT-718: who a write is credited to when a route takes the key or Malafat as the person: the key, or the person
 * (USER). Unlike `postingActorOf` it is never SYSTEM, so what the write audits says who asked for it.
 */
export function writeActorOf(c: AuthReader): PostingActor {
  const auth = c.get('auth');
  return auth.kind === 'apiKey' ? { actorType: 'API_KEY', actorId: auth.apiKey.id, requestId: c.get('requestId') } : { actorType: 'USER', actorId: auth.user.id, requestId: c.get('requestId') };
}

/**
 * The store and actor for lazy posting during a read (ADR-037 decision 8).
 * A key posts through the guarded store as itself; a session's read posts as
 * SYSTEM on the store beneath the guard, because the catch-up is the reconcile
 * job's, not a write by the person. The two always travel together.
 */
export function lazyPostingOf(c: PostingReader, store: LedgerStore): { store: LedgerStore; actor: PostingActor } {
  const auth = c.get('auth');
  const actor = auth ? postingActorFor(auth, c.get('requestId')) : personPostingActorOf(c);
  return { store: actor.actorType === 'SYSTEM' ? unguarded(store) : store, actor };
}

interface PostingReader {
  get(key: 'auth'): AuthContext | undefined;
  get(key: 'identity'): SessionIdentity | undefined;
  get(key: 'requestId'): string;
}

/**
 * MUT-447 (review): a person-level read (the verdict) selects no profile, so authenticate() set no `auth`. Its
 * catch-up posting is SYSTEM, as a session's always is, but only for a signed-in person: anything else is refused
 * rather than handed the store beneath the guard.
 */
function personPostingActorOf(c: PostingReader): PostingActor {
  if (!c.get('identity')) throw principalNotAccepted();
  return { actorType: 'SYSTEM', actorId: null, requestId: c.get('requestId') };
}

/** Exported for requireMinimumBuild (MUT-293), which needs the same public-route exemption authenticate() uses. */
export function endpointKey(c: Context): string | null {
  const endpoint = matchedRoutes(c).find((r) => r.method !== 'ALL' && !r.path.endsWith('*'));
  return endpoint ? `${endpoint.method} ${endpoint.path}` : null;
}

function bearerToken(c: Context): string | null {
  const header = c.req.header('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ', 2);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

function principalNotAccepted(): ApiError {
  return new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation does not accept this kind of credential');
}

function sessionExpired(): ApiError {
  return new ApiError('SESSION_EXPIRED', 'The session has expired or was signed out; sign in again');
}

/** MUT-1970 (ADR-557): what the partner door's business identity routes need to check a bearer credential themselves. */
export type PartnerBearerOptions = Pick<AuthenticateOptions, 'store' | 'environment' | 'rateLimiter' | 'delegation' | 'devices'> & { sessions: Pick<SessionSettings, 'pepper'> };

/**
 * MUT-1970 (ADR-557): a bearer on `/partner/v1/{provider}/profiles/{id}/business-identity`, checked by the same rules as
 * on /v1: an org API key, or a delegated token (the person through the partner app). A device session (a person's
 * phone) is not a partner's credential there. MUT-1290: a paired partner device is, for the routes that take one; each route
 * says so by handling `device`. Null when the request carries no bearer.
 */
export async function partnerBearer(c: Context<AppEnv>, options: PartnerBearerOptions): Promise<{ kind: 'apiKey'; auth: ApiKeyAuth } | { kind: 'delegated'; identity: SessionIdentity } | { kind: 'device'; auth: SessionAuth & { device: DeviceIdentity } } | null> {
  const bearer = bearerToken(c);
  if (!bearer) return null;
  const full = options as AuthenticateOptions;
  if (isOAuthToken(bearer)) return { kind: 'delegated', identity: await authenticateDelegated(c, bearer, full) };
  if (isDeviceSessionToken(bearer)) throw principalNotAccepted();
  if (isPartnerDeviceToken(bearer)) {
    const auth = await verifiedDevice(c, bearer, options);
    await options.store.partnerDevices.touch(auth.device.id, c.get('now')());
    return { kind: 'device', auth };
  }
  return { kind: 'apiKey', auth: await authenticateApiKey(c, bearer, full) };
}
