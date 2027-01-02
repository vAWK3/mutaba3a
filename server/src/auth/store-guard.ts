import { tryGetContext } from 'hono/context-storage';
import { ApiError } from '../errors.js';
import type { AuditEventInput, LedgerStore } from '../repositories/ports.js';
import type { OfficeEntryType } from '../office-writes/entries.js';
import { DELEGATED_AUDIT_VIA } from './delegation.js';
import { ownRowsView, roleCell, roleStoreRefusal, type FirmRole } from './firm-roles.js';
import type { AppEnv } from './middleware.js';
import { moneySeeOnly } from './money-rights.js';
import type { PartnerScope } from './scopes.js';
import type { MembershipRole } from '../repositories/ports.js';
import { accountantReadOnly, officeMayWrite, shareLinkReadOnly, mayRead, mayWriteFor, sessionAccessFor, writeRefusal, type Domain, type Principal, type ProfileWriter } from './writability.js';

/**
 * The third layer of the writability matrix (hosted-portal.md §5, ADR-037
 * decision 7): a guard below the routes, so no route can opt out.
 *
 * Every repository method is classified once:
 *  - `read`     — reads of shared ledger data; any principal.
 *  - `{ read }` — reads of one matrix domain; refused where the principal's
 *                 column is `none` (MUT-42: an API key reads no expense).
 *  - `control`  — bookkeeping every request needs (audit rows, idempotency
 *                 claims, last-used stamps); any principal.
 *  - `operator` — provisioning that only /admin and the operator scripts do
 *                 (firm organizations, keys, users, memberships); refused under
 *                 every guard, which keeps ADR-037 decision 1 true below the routes.
 *                 A person's own standalone profiles (MUT-182) are `sessionOnly`.
 *  - `{ write }` — a write in one matrix domain; allowed only where the
 *                 principal's column is `read-write`.
 *  - `sessionOnly` — a signed-in person's own resource, belonging to no
 *                 organization and so to no matrix domain (MUT-66's inbox, the
 *                 first of its kind). Distinct from `control`, which accepts
 *                 any principal: an API key has no person behind it and so has
 *                 no inbox to reach.
 *  - `provision` — MUT-763 (accountant channel): creating another person's account. Only a signed-in person's session
 *                 reaches it, like `sessionOnly`, but it is a class of its own because that is not enough: any signed-in
 *                 person is a session, so the store method re-checks the operator's approval inside its transaction.
 *                 Every read-only guard (accountant, share link, period download) refuses it, and so does the agent guard.
 *
 * The map is typed over LedgerStore, so a new store method does not compile
 * until it is classified here.
 */
export type MethodAccess = 'read' | 'control' | 'operator' | 'sessionOnly' | 'provision' | { read: Domain } | { write: Domain };

type Repositories = Omit<LedgerStore, 'ping'>;
export type StoreAccess = { readonly [R in keyof Repositories]: { readonly [M in keyof Repositories[R]]-?: MethodAccess } };

export const STORE_ACCESS: StoreAccess = {
  organizations: {
    // MUT-1899 (ADR-662 d7): the operator's per-profile switch (operator console, on the raw store).
    setMoneyOwnerMtb3a: 'operator',
    create: 'operator',
    getById: 'read',
    getByIds: 'read',
    getBySlug: 'read',
    list: 'read',
    // MUT-182: a person's own standalone profiles. Owner checks live in the queries (`ownerUserId`); an API key has no
    // person behind it, so it can neither create nor change one, and `create` (firms, Malafat tenants) stays operator-only.
    createOwned: 'sessionOnly',
    countOwnedBy: 'sessionOnly',
    // MUT-1363: the person's other profiles, for the To review row's "Also in" chip (names only; siblings.ts keeps to what the caller owns).
    listOwnedBy: 'read',
    updateOwned: 'sessionOnly',
    // MAL-2041: a Malafat firm's own key sends the firm's main name (/v1/integration/firm-name).
    renameMalafatFirm: { write: 'integration' },
    typeChangeImpact: 'sessionOnly',
    // MUT-300: the owner's own request (ownership is the route's ownedBy check); enabling, declining and the listing are the operator's.
    setTeam: 'operator',
    // MUT-307: a firm OWNER's approval switch; the route checks the role (approval.ts `assertOwnerOfTeam`).
    setRequireApproval: 'sessionOnly',
    // MUT-312: close (OWNER, BOOKKEEPER) and reopen (OWNER); the month-close routes check the role.
    closeMonth: 'sessionOnly',
    reopenMonth: 'sessionOnly',
  },
  apiKeys: {
    create: 'operator',
    findByPrefix: 'read',
    getById: 'read',
    listByOrganization: 'read',
    touchLastUsed: 'control',
    // A key revokes itself on disconnect and rotation (/v1/integration*, /v1/api-keys/self/revoke).
    revoke: { write: 'integration' },
  },
  users: {
    create: 'operator',
    getById: 'read',
    findByEmail: 'read',
    setPassword: 'operator',
    setStatus: 'operator',
    // MUT-459: only the admin token (CLI) marks an operator; the console never can.
    setOperator: 'operator',
    recordFailedSignIn: 'control',
    recordSignIn: 'control',
    // MUT-191: a person's own preference, written by their session (identity row)
    updateMalafatSuggestions: { write: 'identity' },
    // MUT-418: the person's answers to the trial's card prompt, the same identity-row write.
    updateTrialPrompt: { write: 'identity' },
    // MUT-684 (D18): the person's own language pick, the same identity-row write.
    setLocale: { write: 'identity' },
    setBooksCheckWindow: { write: 'identity' },
    // MUT-2121: the person's default profile and Hide Personal switch, the same identity-row write.
    setProfilePreferences: { write: 'identity' },
    // MUT-535: the person's monthly summary choice from You › Account (identity row); the signed opt-out link writes
    // through the unguarded store, its token standing in for the session.
    setMonthlySummaryMail: { write: 'identity' },
    setGetStartedDismissedAt: { write: 'identity' },
    // MUT-1013: the person's own AI-reading choice; the routes pass the session's user. The reader's job reads it unguarded.
    receiptAiOf: 'read',
    setReceiptAi: { write: 'identity' },
    dismissReceiptAiOffer: { write: 'identity' },
    claimReceiptAiBackfill: { write: 'identity' },
    // MUT-787 (ADR-363): the person's own business role, from You › Account or a business profile they create.
    markBusiness: { write: 'identity' },
    // MUT-787 (ADR-363): the person's own signup choice, recorded after a phone-first signup.
    recordSignupChoice: { write: 'identity' },
    // ADR-279: the promotional-mail opt-out; only the signed links write it (unguarded store), listed for completeness.
    setOfferMail: { write: 'identity' },
    setMailCategory: { write: 'identity' },
    // MUT-762: the person's own phone, from You › Account.
    setPhone: { write: 'identity' },
    // MUT-237: a person's own password, same identity-row write as updateMalafatSuggestions above.
    changePassword: { write: 'identity' },
    // MUT-324: a person's own acceptance of the terms, the same identity-row write.
    latestTermsAcceptance: 'read',
    acceptTerms: { write: 'identity' },
    // MUT-333: closing and keeping one's own account, the same identity-row write as changePassword.
    requestClosure: { write: 'identity' },
    billingPayerHoldsOf: 'sessionOnly',
    cancelClosure: { write: 'identity' },
    // MUT-324 T1: the operator's "who is behind on the terms" list.
    listLatestTermsVersions: 'operator',
    // MUT-527: the operator console's account list (the console runs on the unguarded store, behind the operator gate).
    listForOperator: 'operator',
    // MUT-2266/2268 (ADR-703): the site page behind a sign-up, read only by the operator console and the admin token.
    siteAcquisitionOf: 'operator',
    siteSignupsSince: 'operator',
  },
  // MUT-373: co-owners are added by the operator; a co-owner leaves, or the creator removes one, from their session (the
  // checks run inside removeOwner's transaction). The owners list is read on /v1/me.
  // MUT-306: an owner changes a member's role and removes a member from their own session (the route checks they are the
  // firm's OWNER); the operator's role change runs on /admin, unguarded, as before.
  // MUT-2856: an owner gives a money right from their session; the firm's key has a method of its own, which only lowers.
  // MUT-2863: an owner makes another one from their session; no key can.
  memberships: { grant: 'operator', revoke: 'operator', grantOwner: 'operator', removeOwner: 'sessionOnly', handOver: 'operator', setRole: 'sessionOnly', addFromTeam: 'sessionOnly', setMoneyRight: 'sessionOnly', makeOwner: 'sessionOnly', lowerMoneyRight: { write: 'integration' }, removeMember: 'sessionOnly', find: 'read', listByUser: 'read', listByUsers: 'read', listByOrganization: 'read', listOwnersOf: 'read' },
  sessions: { create: { write: 'identity' }, findByDigest: 'read', getById: 'operator', touch: 'control', revoke: { write: 'identity' }, revokeAllForUser: 'operator', markStepUp: { write: 'identity' }, markConfirmed: { write: 'identity' }, countLiveForUser: 'operator' },
  // MUT-115: a person's own passkeys, written by their session (identity row, like changePassword). Sign-in finds a
  // credential, stamps its use and consumes its challenge on the public routes, which run with no guard, so those
  // methods are refused to every principal; pruning is the server's timer.
  passkeys: {
    listByUser: 'sessionOnly',
    findByCredentialId: 'operator',
    create: { write: 'identity' },
    rename: { write: 'identity' },
    remove: { write: 'identity' },
    recordUse: 'operator',
    createChallenge: 'sessionOnly',
    consumeChallenge: 'sessionOnly',
    pruneChallenges: 'operator',
    // MUT-370: the person's own suggestion state, read on /v1/me and answered by their session (identity row).
    promptOf: 'sessionOnly',
    answerPrompt: { write: 'identity' },
  },
  // MUT-235: issued by /admin, redeemed by the two public setup routes; both run with no guard, so every principal is refused here.
  // MUT-366: the self-service routes are public, so they run with no guard (like redeem); no credential may call these.
  accountSetup: { issue: 'operator', findByDigest: 'operator', redeem: 'operator', issueSignup: 'operator', redeemSignup: 'operator', pruneSignupLinks: 'operator' },
  // MUT-367: the review queue is the operator's (/admin and the CLI); the SIGNUP redeem writes its rows inside redeemSignup.
  // MUT-333: the hard delete runs only from /jobs and /admin, on the unguarded store.
  accountPurge: {
    listDue: 'operator',
    countClosing: 'operator',
    claim: 'operator',
    planOf: 'operator',
    purge: 'operator',
    listStoragePurges: 'operator',
    finishStoragePurge: 'operator',
  },
  // MUT-644 (ADR-277): closed profiles' issued documents, swept by the hourly purge job and exported from /admin only.
  issuingRetention: { listClosed: 'operator', getClosed: 'operator', sweep: 'operator', erase: 'operator', record: 'operator', events: 'operator' },
  // MUT-433: /v1/me reads the person's own flags on the session-scoped store; only the operator (admin routes) writes or
  // lists them. MUT-434's agent principal reads activeFor on the raw store, as authenticate() reads sessions (C4).
  features: { activeFor: 'sessionOnly', grant: 'operator', turnOff: 'operator', offs: 'operator', revoke: 'operator', setAgentAccess: 'sessionOnly', holders: 'operator' },
  // MUT-580 (ADR-374): a partner reads his own link and counts (GET /v1/partner); attribution runs on the base store in
  // the public sign-up routes and inside the account-creating writes; rotation, overrides and the sweep are the operator's.
  partners: {
    activeLink: 'sessionOnly',
    countsFor: 'sessionOnly',
    // MUT-583: the Partner tab's counts and named list, and the desk's "Via your link" badge, on his own session.
    factsFor: 'sessionOnly',
    referralsOf: 'sessionOnly',
    activeLinkOf: 'operator',
    findActiveByCode: 'operator',
    getLink: 'operator',
    rotate: 'operator',
    referralOf: 'operator',
    record: 'operator',
    override: 'operator',
    markPaying: 'operator',
    expireDue: 'operator',
    // MUT-585: the partner accepts the terms himself; the operator's account view reads the date.
    acceptTerms: 'sessionOnly',
    latestTerms: 'sessionOnly',
    // MUT-1065: the partner's accept and his page read whether the version is in force; only the operator changes it.
    termsStatus: 'sessionOnly',
    termsStatusHistory: 'operator',
    setTermsStatus: 'operator',
    termsAcceptances: 'operator',
    reportFacts: 'operator',
  },
  // MUT-581 (ADR-375): the paid-invoice mirror: the Stripe webhook and the backfill write it, the operator's report reads it.
  billingInvoices: { recordPaid: 'operator', attachRefund: 'operator', attachDispute: 'operator', listByUser: 'operator', getByProviderId: 'operator' },
  // MUT-1112 (ADR-386): a person's own consent answers (no organization, so sessionOnly: never an API key); the
  // anonymous counters are read by the operator only, on the unguarded store behind operatorGate.
  // MUT-2318 (ADR-724): marketing_email's change and history, the same person-level rows.
  consents: { answersOf: 'sessionOnly', recordAnswer: 'sessionOnly', countAnswer: 'sessionOnly', counts: 'operator', recordWithHistory: 'sessionOnly', historyOf: 'sessionOnly' },
  // MUT-1224 (ADR-441): a person's own ledger rows and aging stamps (no organization, so sessionOnly: never an API key);
  // the switches are read by the arbiter on every call, set and counted by the operator only (unguarded store behind
  // operatorGate); the prune is the daily job's.
  moments: {
    eventsOf: 'sessionOnly',
    knownClientEventIds: 'sessionOnly',
    record: 'sessionOnly',
    firstEligibleOf: 'sessionOnly',
    markFirstEligible: 'sessionOnly',
    switches: 'sessionOnly',
    setSwitch: 'operator',
    switchChanges: 'operator',
    countsSince: 'operator',
    prune: 'operator',
    rowsSince: 'operator',
    aggregatesSince: 'operator',
    rowsOfUsers: 'operator',
  },
  // MUT-1232 (ADR-444): the goals job reads when people did things, across people: the job's, on the unguarded store.
  goalFacts: { times: 'operator' },
  // MUT-1230 (ADR-445): the arbiter reads the person's own learned profile; the nightly job picks people and writes profiles
  // across people (the job's, on the unguarded store).
  momentProfiles: { of: 'sessionOnly', dueForLearning: 'operator', save: 'operator' },
  // MUT-1233: the product-news issues are the operator's and the send job's (unguarded store); the arbiter reads the sent ones
  // for the discovery hold on a person's own request, so `sentSince` is open to a session (it names no one).
  // MUT-1240 (ADR-470): a person's own threads are `sessionOnly` (the routes check the thread is theirs: 404 otherwise);
  // the queue, audited reads, settings writes, saved replies and support names are the operator's (unguarded base store).
  // MUT-2257 (ADR-661): the accountant review desk. The reviewer's reads and decisions come from his own session (the
  // review routes check REVIEW_POLICY: 404 otherwise); filing, the roster and the export are the operator's and the
  // agents' (operator console and admin token, on the unguarded base store). Never an API key's, an accountant view's or a share link's.
  reviewDesk: {
    createItem: 'operator',
    getItem: 'sessionOnly',
    listItems: 'sessionOnly',
    countByStatus: 'sessionOnly',
    transact: 'sessionOnly',
    appendEvents: 'sessionOnly',
    eventsOf: 'sessionOnly',
    approvedSince: 'operator',
    reviewerAt: 'sessionOnly',
    listReviewers: 'operator',
    setReviewer: 'operator',
    getProfile: 'sessionOnly',
    putProfile: 'sessionOnly',
    markSeen: 'sessionOnly',
    // MUT-2259: the daily notice (support sweep, unguarded store) reads these.
    seenAt: 'sessionOnly',
    lastNotice: 'operator',
  },
  support: {
    createThread: 'sessionOnly',
    getThread: 'sessionOnly',
    listMine: 'sessionOnly',
    hasUnreadReply: 'sessionOnly',
    queue: 'operator',
    messages: 'sessionOnly',
    appendMessage: 'sessionOnly',
    updateThread: 'sessionOnly',
    claimView: 'operator',
    settings: 'sessionOnly',
    saveSettings: 'operator',
    savedReplies: 'operator',
    createSavedReply: 'operator',
    deleteSavedReply: 'operator',
    staffNames: 'sessionOnly',
    setSupportName: 'operator',
    // MUT-1374: the alerts' recipients, the nudge sweep and the retention purge are the job's (unguarded base store).
    operators: 'operator',
    nudgeCandidates: 'operator',
    claimNudge: 'operator',
    purgeBefore: 'operator',
    // MUT-1242: the inbound mail job's lookups (the unguarded base store).
    byReplyTokenHash: 'operator',
    externalIdSeen: 'operator',
    // MUT-1246: the support numbers read counts across people (the operator's and the weekly job's, on the unguarded base store).
    metricRows: 'operator',
    // MUT-1245 (ADR-500): a person reads the calls on their own thread and picks a callback time (the route checks the
    // thread is theirs: 404 otherwise); offering, the allowance count and the reminder sweep are the operator's and the job's.
    getCall: 'sessionOnly',
    callsOf: 'sessionOnly',
    updateCall: 'sessionOnly',
    offerCall: 'operator',
    countCallsOffered: 'operator',
    callReminderCandidates: 'operator',
    claimCallReminder: 'operator',
    // MUT-1711 (ADR-508): conversations. The client's and the accountant's own (the policy in support/kinds/ decides who
    // may read or write: 404 otherwise); /v1/me reads the per-profile unread for any principal that may read /v1/me.
    createConversation: 'sessionOnly',
    // MUT-1563 (ADR-747): document inquiries. The list rows' open question is a read of the selected profile's own.
    openInquiry: 'sessionOnly',
    addInquiryReasons: 'sessionOnly',
    closeInquiry: 'sessionOnly',
    inquiriesOf: 'sessionOnly',
    openInquiriesFor: 'read',
    pairThread: 'sessionOnly',
    getConversation: 'sessionOnly',
    listForProfile: 'sessionOnly',
    listForAccountant: 'sessionOnly',
    appendConversationMessage: 'sessionOnly',
    markRead: 'sessionOnly',
    readsOf: 'sessionOnly',
    unreadByProfile: 'read',
    // MUT-2043: the business Home's Accountant section; the route reads it for the profile's own owner only.
    unreadThreadsOf: 'read',
    accountantMessagesOf: 'sessionOnly',
    getConversationMessage: 'sessionOnly',
    accountantConversationLog: 'sessionOnly',
    // MUT-1714: the file on a message. A participant's own (the route checks the thread through the policy first); the
    // unsent files' prune is the daily job's (unguarded base store).
    startThreadFile: 'sessionOnly',
    getThreadFile: 'sessionOnly',
    completeThreadFile: 'sessionOnly',
    threadFilesOf: 'sessionOnly',
    unsentThreadFilesBefore: 'operator',
    deleteUnsentThreadFile: 'operator',
  },
  productNews: { list: 'operator', get: 'operator', saveDraft: 'operator', approve: 'operator', markSent: 'operator', sentSince: 'sessionOnly', recipientsPage: 'operator', guidePeople: 'operator', guidePersonOf: 'operator' },
  // MUT-2052 (ADR-745): campaign mail senders, the public /go link and the daily job run on the store beneath the guard.
  mailMeasurement: { recordMailSend: 'operator', sendOf: 'operator', recordClick: 'operator', openConversions: 'operator', markConverted: 'operator', closeConversion: 'operator', markOptedOut: 'operator', measurement: 'operator', sentFeatures: 'operator', prune: 'operator' },
  // MUT-1151 (ADR-420): the attack detector writes beneath the guard (like sign-in); the person reads and dismisses their
  // own alerts; incidents are the operator's.
  security: {
    recordDevice: 'operator',
    countFailure: 'operator',
    addAlert: 'operator',
    mailedSince: 'operator',
    markMailed: 'operator',
    unseenAlerts: 'sessionOnly',
    markSeen: 'sessionOnly',
    openIncident: 'operator',
    listIncidents: 'operator',
    closeIncident: 'operator',
    prune: 'operator',
  },
  // MUT-434: the consent page and Connected apps act through a session; the protocol endpoints (/oauth/*, outside /v1)
  // and agent authentication run on the raw store like sign-in, so no principal reaches those methods through a guard.
  oauth: {
    findClient: 'sessionOnly',
    findAuthorizationRequest: 'sessionOnly',
    decide: 'sessionOnly',
    listLiveGrants: 'sessionOnly',
    revokeGrant: 'sessionOnly',
    // MUT-593: Connected apps' revoke of Malafat for one firm.
    revokeForUserTenant: 'sessionOnly',
    createClient: 'operator',
    createConfidentialClient: 'operator',
    disableClient: 'operator',
    claimAssertion: 'operator',
    upsertCimdClient: 'operator',
    createAuthorizationRequest: 'operator',
    findCode: 'operator',
    findGrant: 'operator',
    exchangeCode: 'operator',
    findToken: 'operator',
    findTokenById: 'operator',
    rotateRefresh: 'operator',
    revokeAllForUser: 'operator',
    touchGrant: 'operator',
    cleanup: 'operator',
  },
  signupReviews: { list: 'operator', findByUser: 'operator', digestFacts: 'operator', markNotified: 'operator', approve: 'operator', decline: 'operator' },
  // MUT-594/595: Malafat seats. The sync is Malafat's key writing the integration; a claim and the lookups run in
  // Sign in with Malafat (MUT-595), outside /v1's guard; a person's own seats list in a session.
  externalIdentities: { syncMembers: { write: 'integration' }, findBySubject: 'operator', claim: 'operator', listByUser: 'sessionOnly', listByOrganization: 'sessionOnly', link: 'operator' },
  // MUT-618: emailed sign-in codes, on public routes, unguarded, like sign-in.
  signInCodes: { issue: 'operator', attempt: 'operator', prune: 'operator' },
  // MUT-710 (ADR-274): the second step runs on the public sign-in routes (no guard) and on the person's own /v1/me
  // routes. Turning it on or off and new recovery codes are identity writes; the challenge bookkeeping is the person's
  // own; pruning is the server's timer.
  twoFactor: {
    get: 'sessionOnly',
    enable: { write: 'identity' },
    disable: { write: 'identity' },
    recordStep: 'sessionOnly',
    reserveTry: 'sessionOnly',
    clearFailures: 'sessionOnly',
    replaceRecoveryCodes: { write: 'identity' },
    useRecoveryCode: 'sessionOnly',
    recoveryCodesLeft: 'sessionOnly',
    listTotpSecrets: 'sessionOnly',
    resealTotp: 'sessionOnly',
    createChallenge: 'sessionOnly',
    findChallenge: 'sessionOnly',
    spendAttempt: 'sessionOnly',
    consumeChallenge: 'sessionOnly',
    recordCodeSent: 'sessionOnly',
    pruneChallenges: 'operator',
    ownsIssuingProfile: 'sessionOnly',
    issuingOwnersWithoutTwoFactor: 'operator',
  },
  // MUT-595: Sign in with Malafat runs on public routes, unguarded, like sign-in.
  // BAR-38: sign-in plumbing on the raw store, like malafatSignIns.
  barmajiyatIdentities: { findByUid: 'operator', findByUser: 'sessionOnly', link: 'operator', noteEmail: 'operator', unlink: 'operator' },
  // BAR-46: written by the reconciler job, read by the access gate (never through a request's own store).
  // MUT-2706: `get` is also read by /v1/me, for a signed-in person's own businesses.
  // MUT-2856: and under the firm's key, whether its owners give money rights: which service keeps the team, nothing else.
  businessTeams: { get: 'read', listTeamSourced: 'operator', record: 'operator', addMirrored: 'operator', pendingDetails: 'operator', claimDetails: 'operator', noteDetails: 'operator', releaseDetails: 'operator', endDetails: 'operator' },
  // MUT-2505: the setup routes check the person themselves, beneath the guard.
  businessSetup: { takeWriteLease: 'operator', releaseWriteLease: 'operator', listPeopleEditors: 'operator', peopleEditorApps: 'operator', addPeopleEditor: 'operator', removePeopleEditor: 'operator' },
  // MUT-2418: the owner's door (routes/billing-details.ts).
  billingDetails: { due: 'read', get: 'sessionOnly', owing: 'sessionOnly', save: 'sessionOnly' },
  malafatSignIns: { create: 'operator', claimCallback: 'operator', recordResult: 'operator', claimResult: 'operator', issueTicket: 'operator', findByTicket: 'operator', proveLink: 'operator', claimCompletion: 'operator' },
  integrations: {
    findByOrganizationAndProvider: 'read',
    listByOrganizationsAndProvider: 'read',
    findByProviderAndTenant: 'read',
    listByOrganization: 'read',
    connect: { write: 'integration' },
    disconnect: { write: 'integration' },
    // MUT-593: the operator's per-firm switch (operator console, on the raw store).
    setDelegation: 'operator',
    // MUT-726: the operator sets where a Tax Authority connect from Malafat may return.
    setReturnHosts: 'operator',
    // MUT-1883: issuing reads Malafat's link templates for its missing items; only the import script keeps them.
    fixLinksOf: 'read',
    setFixLinks: 'operator',
    matterLinkOf: 'read',
    setMatterLink: { write: 'integration' },
  },
  // MUT-1738 (ADR-513 d3): Malafat registers its step-up key with the firm's key; a delegated issuing call reads the keys
  // and spends its assertion id (bookkeeping of the check, like idempotency claims).
  stepUp: { putKey: { write: 'integration' }, usableKeys: 'read', claimJti: 'control' },
  // MUT-1740 (ADR-513 d5): Malafat's brand pack; issuing reads it to print while it is kept. MUT-1883: the push is
  // retired; only the import script (on the raw store) removes a pack.
  brandPacks: { get: 'read', remove: 'operator' },
  // MUT-1883 (ADR-542): the business profile's brand; written as the profile's issuing setup is (a session; the route
  // keeps it to the owners). `changed` tells partner apps of a brand change kept in the issuer details or images.
  businessBrand: { names: 'read', get: { read: 'issuing' }, save: { write: 'issuing' }, changed: { write: 'issuing' } },
  // MUT-1970 (ADR-557): the partner outbox. Written only inside the identity writers' own transactions; read by the
  // partner door and the drift job, both on the store beneath the guard (no person).
  // MUT-1899: an entity event is bookkeeping of a write the route already allowed.
  // MUT-1751, MUT-1782: read and written beneath the guard, once the route has decided who may.
  entitlements: { liveRows: 'operator', observe: 'operator', grant: 'operator', end: 'operator' },
  // MUT-1176: the owner lists, pairs and ends; the code and the token are looked up beneath the guard.
  // MUT-1274: day closes; the close itself is kept to the owners (or a paired device) by its route.
  dayCloses: { draft: { read: 'issuing' }, close: { write: 'issuing' }, list: { read: 'issuing' }, getById: { read: 'issuing' } },
  // MUT-1640: a person's request starts or reads a job only through a route that checked them, beneath the guard.
  backgroundJobs: { enqueue: 'operator', latest: 'operator', find: 'operator', claim: 'operator', save: 'operator', prune: 'operator' },
  partnerDevices: { create: 'sessionOnly', list: 'sessionOnly', getById: 'sessionOnly', revoke: 'sessionOnly', findByCodeDigest: 'operator', findByPrefix: 'operator', activate: 'operator', touch: 'operator' },
  // MUT-2554: the partner door and the operator's CLI, on the raw store.
  partnerProfiles: { provision: 'operator', addFromTeam: 'operator', hasLeftovers: 'operator', connectOwned: 'operator', listConnectable: 'operator', listOwnerless: 'operator', assignOwner: 'operator' },
  partnerEvents: { businessIdentityVersion: 'operator', feed: 'operator', laggingConnections: 'operator', entityChanged: 'control', moneySetupChanged: 'control', connectedProfiles: 'operator', registerWebhook: 'operator', removeWebhook: 'operator', claimDue: 'operator', pushed: 'operator', pushFailed: 'operator', pushList: 'operator', pushAgain: 'operator' },
  audit: { append: 'control', listByOrganization: 'read', list: 'read', countSince: 'read', changedSince: 'read' },
  idempotency: { claim: 'control', get: 'read', complete: 'control', fail: 'control' },
  // MUT-131: partitioned by user, not organization — an API key has no person behind it (MUT-66's rationale for inboxEntries, below).
  userIdempotency: { claim: 'sessionOnly', get: 'sessionOnly', complete: 'sessionOnly', fail: 'sessionOnly' },
  // MUT-507: findByTaxId is the invoice inbox's client lookup, a read like getById.
  // MUT-2043: the last reminder to pay, written by the business Home's Remind (a customers write, like editing one).
  customerReminders: { markReminded: { write: 'customers' }, lastRemindedOf: 'read', record: { write: 'customers' }, undo: { write: 'customers' }, history: 'read', lastByCurrency: 'read', logOf: 'read', stepsOf: 'read' },
  /**
   * MUT-2322 (epic MUT-2321): Collections is customer data: the policy and the sequences are written by the people the
   * routes allow (owners, co-owners, bookkeepers); accountants read. The daily sweep writes on the raw store.
   */
  // MUT-2341: the person's own dismissals on a profile's Home (a preference, not a record; the routes are session-only).
  // MUT-2768: a person's own names for vendors, on no organization.
  vendorAliases: { listOf: 'sessionOnly', learn: 'sessionOnly' },
  homeDismissals: { listOf: 'sessionOnly', put: 'sessionOnly', remove: 'sessionOnly' },
  // MUT-2339: the daily push job's claim.
  collectionPushLog: { claim: 'operator' },
  collectionPolicies: { get: 'read', put: { write: 'customers' }, autoStartProfiles: 'operator' },
  collectionSequences: { start: { write: 'customers' }, get: 'read', openOf: 'read', latestOf: 'read', update: { write: 'customers' }, list: 'read', listOpen: 'operator' },
  /**
   * MUT-2323: a collection file's decisions are customer data; its evidence is customer files (attachments): a person's
   * session writes them (the routes allow owners and co-owners), accountants read. The sweep purges on the raw store.
   */
  collectionCases: { get: 'read', listOf: 'read', set: { write: 'customers' } },
  caseEvidence: { start: 'sessionOnly', get: { read: 'attachments' }, completeFile: 'sessionOnly', listOf: { read: 'attachments' }, remove: 'sessionOnly', purgeOld: 'operator' },
  // MUT-2083: the bell is the person's own; the routes are session-only and /v1/me reads the flag for any principal that may read it.
  notifications: { record: 'sessionOnly', recentOf: 'sessionOnly', hasUnread: 'read', markRead: 'sessionOnly', markAllRead: 'sessionOnly', markRequestRead: 'sessionOnly', readRequestKeys: 'sessionOnly' },
  customers: { create: { write: 'customers' }, getById: 'read', list: 'read', update: { write: 'customers' }, archive: { write: 'customers' }, findByTaxId: 'read', findByName: 'read', listRecent: 'read', namesOf: 'read', withoutTaxId: 'read', collectionLevelOf: 'read', setCollectionLevel: { write: 'customers' } },
  projects: {
    create: { write: 'projects' },
    officeMatter: { write: 'projects' },
    // MUT-2788: income saved before its client's first matter existed; asked only when Malafat sends that matter.
    takeEarlierIncome: { write: 'projects' },
    getById: 'read',
    list: 'read',
    update: { write: 'projects' },
    archive: { write: 'projects' },
    countActiveByCustomer: 'read',
    hasMatters: 'read',
    hasPostedActivity: 'read',
    // MUT-1456 (ADR-475)
    findActiveByName: 'read',
    unarchive: { write: 'projects' },
    entryCounts: 'read',
    remove: { write: 'projects' },
    // Moving entries is an expenses write (a submitter moves their own expenses onto a no-customer project); the route
    // asks payments:write first when the call names an Owed or a Received.
    setEntries: { write: 'expenses' },
  },
  // Links customers and projects alike (import); the two rows have the same columns.
  externalReferences: { link: { write: 'customers' }, findByExternalId: 'read', findByExternalIds: 'read', findByEntities: 'read' },
  vatRates: { upsert: { write: 'agreements' }, list: 'read', effectiveOn: 'read' },
  agreements: {
    create: { write: 'agreements' },
    getById: 'read',
    list: 'read',
    listInstallments: 'read',
    getInstallment: 'read',
    // Posting and charging are agreement terms coming due (/v1/installments/*, retainer changes); lazy posting by a session uses unguarded().
    postInstallment: { write: 'agreements' },
    listUnpostedDue: 'read',
    applySupplement: { write: 'agreements' },
    reduce: { write: 'agreements' },
    // MUT-444: the route also requires payments:write (R7), since it moves payments; the store write is the agreement's.
    correct: { write: 'agreements' },
    listSupplements: 'read',
    cancel: { write: 'agreements' },
    appendVersion: { write: 'agreements' },
    listVersions: 'read',
    listRetainers: 'read',
    listCharges: 'read',
    createPostedCharge: { write: 'agreements' },
    // MUT-100: contingency terms and outcomes are agreement writes, Malafat's alone.
    updateContingencyTerms: { write: 'agreements' },
    recordOutcome: { write: 'agreements' },
    correctOutcome: { write: 'agreements' },
  },
  receivables: {
    getById: 'read',
    getByIdIncludingDeleted: 'read',
    getByIds: 'read',
    list: 'read',
    count: 'read',
    listEligible: 'read',
    statementSources: 'read',
    periodSources: 'read',
    countOutstandingByProject: 'read',
    credit: { write: 'payments' },
    // MUT-1662: won't be paid is the person's own money write, as a credit is.
    writeOff: { write: 'payments' },
    undoWriteOff: { write: 'payments' },
    listWrittenOff: 'read',
    listCredits: 'read',
    creditsOn: 'read',
    creditsIn: 'read',
    // MUT-65: "Owed", a bare receivable written outside an Agreement.
    createAdjustment: { write: 'payments' },
    softDeleteAdjustment: { write: 'payments' },
    // MUT-223: moving an Owed entry's date is the same row's write as creating or voiding it.
    redateAdjustment: { write: 'payments' },
  },
  payments: {
    create: { write: 'payments' },
    // MUT-1443: a bundle of cheques, the same write as one settle.
    createMany: { write: 'payments' },
    getById: 'read',
    list: 'read',
    listAllocations: 'read',
    listAllocationsFor: 'read',
    listLiveAllocationsOn: 'read',
    allocationHistory: 'read',
    allocate: { write: 'payments' },
    reverse: { write: 'payments' },
    // MUT-443: a reversal and its replacement in one write; the same domain as each half.
    correct: { write: 'payments' },
    findReplacedBy: 'read',
    findStandingReplacement: 'read',
    findByClientRequestKey: 'read',
    // MUT-2622: what a received entry is and who it came from; the same write as its date.
    describe: { write: 'capture' },
    // MUT-1135: Needs invoice (where invoicing is off) reads the statement's income.
    statementIncomeWithoutInvoice: 'read',
    // MUT-2619: across profiles, for the person's own bell (the source narrows the profiles by role).
    recentReceivedFromOthers: 'sessionOnly',
    statementIncomeWithoutInvoiceCounts: 'read',
    // MUT-2558: the income a statement's money in may already be.
    listNotOnStatement: 'read',
    allocationsByRequestKey: 'read',
    // MUT-61: the capture row's entire write surface — a person's own unallocated Received and its undo.
    capture: { write: 'capture' },
    undoCapture: { write: 'capture' },
    // MUT-223: re-dating a person's own capture (a settle payment included: settle writes origin CAPTURE).
    redateCapture: { write: 'capture' },
    // MUT-1472: which bank account a captured payment went into; the same write as its date.
    setPaymentAccount: { write: 'capture' },
    setReceiptNumber: { write: 'payments' },
    linkCustomer: { write: 'payments' },
    // MUT-2560: two entries of one payment made one, and that taken back.
    joinSame: { write: 'payments' },
    splitSame: { write: 'payments' },
    // MUT-1956 (S3b): Skip on a Received (at capture or at issue) remembered as a private sale; the same write as linking a client.
    markPrivateSale: { write: 'payments' },
  },
  attachments: {
    create: { write: 'attachments' },
    setKey: { write: 'attachments' },
    getById: 'read',
    list: 'read',
    complete: { write: 'attachments' },
    softDelete: { write: 'attachments' },
    // MUT-2622: a payslip on the person's own received money; the route checks both.
    createOwnEntryFile: { write: 'capture' },
    completeOwnEntryFile: { write: 'capture' },
    // MUT-2176 (ADR-643): papers on an issued document.
    createPaper: { write: 'issuing' },
    completePaper: { write: 'issuing' },
    papersOf: 'read',
    countPapers: 'read',
    linkPaper: { write: 'issuing' },
    unlinkPaper: { write: 'issuing' },
    // MUT-2547 (ADR-762): Unassigned's files on nothing, for the people of the profile.
    listUnplaced: 'read',
    countUnplaced: 'read',
    placeOnCustomer: { write: 'issuing' },
    removeUnplaced: { write: 'issuing' },
  },
  // MUT-56: the scan sweep's and the operator's: jobs run on the unguarded store, so no key or session ever reaches these.
  scans: { claimNext: 'operator', failExhausted: 'operator', pinGeneration: 'operator', applyVerdict: 'operator', markFailed: 'operator', rescan: 'operator', report: 'operator' },
  feeProposals: { create: { write: 'agreements' }, getById: 'read', list: 'read', findOpenByProject: 'read', transition: { write: 'agreements' } },
  // MUT-42: the session's whole write surface, and nothing an API key may even read.
  expenses: {
    create: { write: 'expenses' },
    getById: { read: 'expenses' },
    list: { read: 'expenses' },
    update: { write: 'expenses' },
    softDelete: { write: 'expenses' },
    totalsByCurrency: { read: 'expenses' },
    countsByCategory: { read: 'expenses' },
    // MUT-1990: the Suppliers list, narrowed like the totals (a submitter's own rows, an accountant's receipted ones).
    supplierSummaries: { read: 'expenses' },
    spentByVendor: { read: 'expenses' },
    // MUT-1390: the person's own vendor filings per profile (profile suggestion); ids and keys, no amounts.
    vendorFilingsBy: { read: 'expenses' },
    // MUT-2768: the person's own earlier expenses as the profile rules read them.
    vendorChargesBy: { read: 'expenses' },
    // MUT-589: to another of the person's profiles (the route checks they may write it).
    moveToProfile: { write: 'expenses' },
    // MUT-1135: Needs receipt reads like the list; "No receipt" is a write (an accountant reads, never marks).
    needsReceipt: { read: 'expenses' },
    needsReceiptCounts: { read: 'expenses' },
    // MUT-1651 (ADR-497): ids for Books check R4, the desk's per-client count, and the Without receipt bucket's totals (no rows) read like the counts; the month waive and the undo are writes (an accountant reads, never marks).
    needsReceiptIds: { read: 'expenses' },
    needsReceiptTotals: { read: 'expenses' },
    needsReceiptByMonth: { read: 'expenses' },
    withoutReceiptSummaries: { read: 'expenses' },
    // The bucket's ROWS are expenses with no receipt: classified as a read, refused for an accountant below (ACCOUNTANT_REFUSED_READS, ADR-258).
    withoutReceiptItems: { read: 'expenses' },
    waiveNeedsReceiptMonth: { write: 'expenses' },
    waiveReceipts: { write: 'expenses' },
    unwaiveReceipts: { write: 'expenses' },
    setReceiptWaived: { write: 'expenses' },
    // MUT-574 phase 2 (ADR-629): the last allocation check, written by the check of a saved expense.
    recordAllocationCheck: { write: 'expenses' },
    // MUT-1468: how it was paid, a change of the expense (outside the month close; the route decides).
    setPaidWith: { write: 'expenses' },
    // MUT-1472: "As last time", a read of the vendor's newest payment answer.
    lastPaymentForVendor: { read: 'expenses' },
  },
  // MUT-267 (ADR-094): groups are part of the expenses domain — same session-only scopes, nothing an API key may read.
  expenseGroups: {
    create: { write: 'expenses' },
    getById: { read: 'expenses' },
    list: { read: 'expenses' },
    update: { write: 'expenses' },
    softDelete: { write: 'expenses' },
    setOverride: { write: 'expenses' },
    clearOverride: { write: 'expenses' },
    overridesForExpense: { read: 'expenses' },
  },
  expenseCategories: {
    create: { write: 'expenses' },
    getById: { read: 'expenses' },
    list: { read: 'expenses' },
    seed: { write: 'expenses' },
    update: { write: 'expenses' },
    applyChanges: { write: 'expenses' },
  },
  // MUT-1472 (ADR-482): a profile's cards and bank accounts are expense data. Owners and bookkeepers add and change them;
  // accountants and firm submitters read (a submitter picks one, firm-roles.ts SUBMITTER_REFUSED_WRITES).
  paymentAccounts: {
    create: { write: 'expenses' },
    getById: { read: 'expenses' },
    list: { read: 'expenses' },
    defaultFor: { read: 'expenses' },
    findByTail: { read: 'expenses' },
    update: { write: 'expenses' },
  },
  // MUT-2007: saved items are the issuer's: who may issue writes them, an accountant reads.
  savedItems: { create: { write: 'issuing' }, getById: { read: 'issuing' }, list: { read: 'issuing' }, update: { write: 'issuing' }, setArchived: { write: 'issuing' }, countLive: { read: 'issuing' }, touch: { write: 'issuing' } },
  // MUT-2456 (ADR-750 d6): a person's goals. Session only, and the routes reach only the caller's own You (savings-goals/access.ts).
  savingsGoals: {
    list: 'sessionOnly',
    getById: 'sessionOnly',
    entriesOf: 'sessionOnly',
    create: 'sessionOnly',
    update: 'sessionOnly',
    remove: 'sessionOnly',
    addEntry: 'sessionOnly',
    removeEntry: 'sessionOnly',
    buy: 'sessionOnly',
    unbuy: 'sessionOnly',
  },
  // MUT-2462 (ADR-777): what is regular on a person's You; reached as goals are.
  regularItems: { list: 'sessionOnly', getById: 'sessionOnly', create: 'sessionOnly', update: 'sessionOnly', remove: 'sessionOnly', dismissed: 'sessionOnly', setDismissed: 'sessionOnly', months: 'sessionOnly', claimMonth: 'sessionOnly', settleMonth: 'sessionOnly', removeMonth: 'sessionOnly' },
  // MUT-2452 (ADR-750 d5): what owners took from the business, read by whoever reads its budget. Writing is the person's own
  // (the routes: an owner, for themselves), so an office with a writing grant is refused there.
  ownWithdrawals: {
    listByBusiness: { read: 'budgets' },
    // An accountant whose old grant is on You reads its totals, this income among them.
    listByPerson: { read: 'budgets' },
    getById: { read: 'budgets' },
    create: { write: 'budgets' },
    update: { write: 'budgets' },
    remove: { write: 'budgets' },
  },
  // MUT-1515 (ADR-743): who may write a profile's budgets writes them (an accountant with a writing grant too); approving is the owners' (the route).
  budgets: {
    fiscalStartOf: { read: 'budgets' },
    setFiscalStart: { write: 'budgets' },
    list: { read: 'budgets' },
    getById: { read: 'budgets' },
    create: { write: 'budgets' },
    setStatus: { write: 'budgets' },
    deleteDraft: { write: 'budgets' },
    linesOf: { read: 'budgets' },
    getLine: { read: 'budgets' },
    addLines: { write: 'budgets' },
    updateLine: { write: 'budgets' },
    removeLines: { write: 'budgets' },
    restoreLines: { write: 'budgets' },
    changesOf: { read: 'budgets' },
  },
  // MUT-1443 (ADR-493): cheques ride on their money: income's are the person's capture writes, a paid-with cheque's
  // return is a bills write; every read is the payments domain (an accountant reads, never writes).
  cheques: {
    attach: { write: 'capture' },
    getById: { read: 'payments' },
    list: { read: 'payments' },
    forPayments: { read: 'payments' },
    forBillPayments: { read: 'payments' },
    forExpenses: { read: 'payments' },
    update: { write: 'capture' },
    setState: { write: 'capture' },
    bounce: { write: 'capture' },
    setFeeExpense: { write: 'capture' },
    undoBounce: { write: 'capture' },
    markReturned: { write: 'bills' },
    undoReturn: { write: 'bills' },
    toDepositByDay: { read: 'payments' },
  },
  // MUT-1483: a cheque that arrived by email. The intake (a job, on the unguarded store) writes it; the person reads their
  // To confirm list (payments) and confirms or dismisses with the same capture write as a recorded cheque.
  chequeIntakes: {
    create: 'operator',
    getById: { read: 'payments' },
    listPending: { read: 'payments' },
    resolve: { write: 'capture' },
  },
  // MUT-254: vendors are expense data — session-only; Malafat's API key never reads or writes them (MUT-298 D1).
  vendors: {
    resolve: { write: 'expenses' },
    // MUT-2890: the person's answer on the supplier's page.
    setCountry: { write: 'expenses' },
    touch: { write: 'expenses' },
    getById: { read: 'expenses' },
    search: { read: 'expenses' },
    // MUT-1029: the ranking's history and the ranked vendors.
    history: { read: 'expenses' },
    listByIds: { read: 'expenses' },
    listWithNames: { read: 'expenses' },
    // MUT-2547: a name a person put on a vendor is that vendor's from then on.
    learnName: { write: 'expenses' },
    // MUT-441: the read job fills a receipt's vendor by registration no. (it runs unguarded; a session may read it too).
    findByRegistration: { read: 'expenses' }, findByName: { read: 'expenses' },
    // MUT-589 TD-308: a failed move takes back the vendor it just made.
    removeIfUnused: { write: 'expenses' },
  },
  expenseReceipts: {
    create: { write: 'expenses' },
    setKey: { write: 'expenses' },
    getById: { read: 'expenses' },
    listByExpense: { read: 'expenses' },
    complete: { write: 'expenses' },
    softDelete: { write: 'expenses' },
    // MUT-270: counts for the entries feed, across the person's own profiles (the route resolves them from memberships).
    countReadyByExpenseIds: { read: 'expenses' },
    // MUT-2764: the numbers on the papers of the profiles a look-alike search covers.
    papersOnExpenses: { read: 'expenses' },
    papersCarrying: { read: 'expenses' },
    // MUT-314: a period's receipts, for the report's file names and the receipts zip.
    listReadyByExpenseIds: { read: 'expenses' },
    // MUT-1664: the receipt each list row shows.
    firstReadyByExpenseIds: { read: 'expenses' },
    kindsOf: { read: 'expenses' },
    billKindsOfExpenses: { read: 'expenses' },
    // MUT-255: the receipts library.
    list: { read: 'expenses' },
    countByFilingStatus: { read: 'expenses' },
    // MUT-2519: counts only, and never the receipts nobody recognised.
    toReviewByInvoiceMonth: { read: 'expenses' },
    countPendingSince: { read: 'expenses' },
    // MUT-818: the daily prune of uploads that never finished (a job, no session).
    unfinishedUploadsBefore: 'operator',
    dropUnfinishedUpload: 'operator',
    setSuggested: { write: 'expenses' },
    // MUT-1421: a person's correction of the document kind.
    setDocumentKind: { write: 'expenses' },
    // MUT-2547 (ADR-762): Unassigned.
    countUnknown: { read: 'expenses' },
    setUnknown: { write: 'expenses' },
    setParty: { write: 'expenses' },
    // MUT-970: the category and customer filled in before review.
    setDraft: { write: 'expenses' },
    fileAsExpense: { write: 'expenses' },
    // MUT-1219: approve with the other documents of its payment (an open R2 finding) filed onto the new expense.
    fileAsExpenseWithPair: { write: 'expenses' },
    // MUT-389: onto an expense that already exists.
    fileOntoExpense: { write: 'expenses' },
    // MUT-1328: onto another expense of the profile, or back to To review.
    refile: { write: 'expenses' },
    // MUT-397: the MUT-44 completion under the expense lock.
    completeOnExpense: { write: 'expenses' },
    // MUT-503: to another of the person's profiles (the route checks they may write it).
    moveToProfile: { write: 'expenses' },
    // The operator's edit-rate figure (/admin only): across every profile, counts only.
    editRates: 'operator',
    // MUT-441: the server's read job and its sweep, across every profile, run only from /jobs and the operator's
    // feature grant, on the unguarded store; no principal reaches them through a guard.
    claimRead: 'operator',
    releaseRead: 'operator',
    // MUT-1092: the read job stores the content hash; the backfill script lists what still lacks one, across profiles.
    setContentHash: 'operator',
    // MUT-1332: the thumbnail job and its backfill act for no principal.
    setThumbnail: 'operator',
    listThumbnailBacklog: 'operator',
    listUnhashed: 'operator',
    getForJob: 'operator',
    // MUT-2606: the person's bell reads its receipts by event key, on any profile; the source leaves out a profile they cannot see.
    forBell: 'sessionOnly',
    // MUT-1073: the email intake's duplicate check, on the store beneath the guard (a job, not a person).
    existingContentHashes: 'operator',
    // MUT-1363: which of the person's other profiles hold the same file, for the To review chip; one batched read, no amounts or names.
    profilesHoldingHashes: { read: 'expenses' },
    // MUT-1078: the fingerprint of a receipt, written and looked up by the read job and the email intake (jobs, not a person).
    setFingerprint: 'operator',
    findApprovedByFingerprint: 'operator',
    releaseMovedRead: 'operator',
    finishRead: 'operator',
    listPendingForSweep: 'operator',
    markBacklogPending: 'operator',
    // MUT-1013: the AI opt-in reads the person's receipts across their profiles on the unguarded store.
    getUploadedBy: 'operator',
    listAiBackfillCandidates: 'operator',
    // MUT-1647: the Home ask's count of the person's own receipts with a gap (GET /v1/me, the person's session).
    uploadedSuggestionsSince: 'sessionOnly',
    // MUT-1009: the AI read's phase of the read job, its sweep and the opt-in's requester, on the unguarded store.
    markAiPending: 'operator',
    claimAiRead: 'operator',
    releaseAiRead: 'operator',
    finishAiRead: 'operator',
    listAiPendingForSweep: 'operator',
    // MUT-514: the operator's re-read command (`receipts:reread`), across every profile.
    listServerReadToReview: 'operator',
    resetForReread: 'operator',
  },
  /**
   * MUT-66. Capturing is the person's own business, on no profile — hence
   * `sessionOnly`, the one classification that is neither "any principal" nor
   * a matrix domain. Filing keeps the *existing* `{ write: Domain }` shape of
   * the record it creates, deliberately: that is what makes filing refused in
   * exactly the places a direct create already is — filing as an expense lands
   * on any profile the person belongs to, filing as income is refused
   * READ_ONLY_PROFILE on a Malafat-fed one — with no inbox-specific
   * writability logic anywhere.
   */
  inboxEntries: {
    create: 'sessionOnly',
    getById: 'sessionOnly',
    list: 'sessionOnly',
    update: 'sessionOnly',
    delete: 'sessionOnly',
    // MUT-240: the person's own count, for the Capture hub's Recent handle — the same
    // basis as every other method here. /admin's per-user support lookup calls it too,
    // unguarded, so this change does not touch that route's behaviour.
    countByUser: 'sessionOnly',
    // MUT-437 (TD-258): the agent's look-alike candidates; the person's own captures only.
    listMatchCandidates: 'sessionOnly',
    fileAsExpense: { write: 'expenses' },
    fileAsIncome: { write: 'payments' },
  },
  // MUT-437 (D15): one agent expense write at a time per person; nothing but an agent calls it.
  agentWriteLock: {
    run: 'sessionOnly',
  },
  // MUT-161; MUT-194 (ADR-075) adds the optimistic update and the soft delete.
  // MUT-568 (ADR-260): the issuing core. `issue` posts its own Owed/Received/credit inside the issuing domain's write.
  issuing: {
    // MUT-1962 (ADR-554): the drift count's scan, a job beneath the guard.
    identityRows: 'operator',
    // MUT-1963 (ADR-554 d7): the one-off reconcile job's write, beneath the guard.
    reconcileIdentity: 'operator',
    getIssuer: { read: 'issuing' },
    // MUT-2791: the contacts held until the details exist, read and written as those are.
    getHeldContacts: { read: 'issuing' },
    holdContacts: { write: 'issuing' },
    // MUT-2898: the letterhead held beside them.
    getHeldLetterhead: { read: 'issuing' },
    holdLetterhead: { write: 'issuing' },
    // MUT-2639: a country code, a time zone and a currency, asked wherever a rule is (a submitter's expense too).
    rulesFactsOf: 'read',
    putIssuer: { write: 'issuing' },
    // MUT-646: the invoicing setup.
    getSetup: { read: 'issuing' },
    logoOrganizationIds: { read: 'issuing' },
    // MUT-1837: an accountant's search over the client books of their own session, like entries.clientDeskCounts.
    searchAcross: 'sessionOnly',
    offerSendOrganizationIds: { read: 'issuing' },
    // MUT-2143 (ADR-639): the document-type switches (read with the rules, written by the owner), the learned signals, cancellations.
    documentTypeSwitches: { read: 'issuing' },
    setDocumentTypeSwitches: { write: 'issuing' },
    learnedSignals: { read: 'issuing' },
    cancellationsOf: { read: 'issuing' },
    // MUT-2568: delivery notes marked not for invoice (the mark is an issuing write).
    noteMarksOf: { read: 'issuing' },
    setNoteNotForInvoice: { write: 'issuing' },
    markSetup: { write: 'issuing' },
    addLogo: { write: 'issuing' },
    clearLogo: { write: 'issuing' },
    getLogo: { read: 'issuing' },
    // MUT-1633: signature and stamp images, like the logo.
    addSignImage: { write: 'issuing' },
    clearSignImage: { write: 'issuing' },
    getSignImage: { read: 'issuing' },
    // MUT-660: documents due (reads), the books split (reads) and the not-for-invoice mark (an issuing write).
    dueInputs: { read: 'issuing' },
    incomeContext: { read: 'issuing' },
    setNotForInvoice: { write: 'issuing' },
    cancelPaymentRequest: { write: 'issuing' },
    // MUT-2829: a payment that has its receipt, put on the invoice it was for, and taken off again.
    putPaymentOnInvoice: { write: 'issuing' },
    takePaymentOffInvoice: { write: 'issuing' },
    paymentRequestFacts: { read: 'issuing' },
    quoteRows: { read: 'issuing' },
    fromQuoteOf: { read: 'issuing' },
    // MUT-2545: a quote's rounds and the quotes page.
    quoteRoundsOf: { read: 'issuing' },
    quotePlace: { read: 'issuing' },
    quotePlaceCounts: { read: 'issuing' },
    // MUT-1641: the list's chip counts and a document's log.
    counts: { read: 'issuing' },
    months: { read: 'issuing' },
    documentEvents: { read: 'issuing' },
    // MUT-1607: the due-date suggestion reads the newest invoices' offsets.
    dueHistory: { read: 'issuing' },
    // MUT-2217: the issue drawer's order-number prefill.
    lastOrderRef: { read: 'issuing' },
    // MUT-2151: the type suggestion reads the newest opening documents' types.
    openingTypeHistory: { read: 'issuing' },
    // MUT-571: the Tax Authority connection (owner writes; the issue path refreshes under the lock).
    getTaxConnection: { read: 'issuing' },
    putTaxConnection: { write: 'issuing' },
    deleteTaxConnection: { write: 'issuing' },
    withTaxConnectionLock: { write: 'issuing' },
    // MUT-571 AC3: across profiles, for the reminder job only (the unguarded store).
    taxConnectionsEndingBetween: 'operator',
    // MUT-1321: sends of the unified files (an issuing write; the list and status read are issuing reads).
    addUniformFileTransmission: { write: 'issuing' },
    listUniformFileTransmissions: { read: 'issuing' },
    getUniformFileTransmission: { read: 'issuing' },
    updateUniformFileTransmission: { write: 'issuing' },
    counters: { read: 'issuing' },
    setStartingNumber: { write: 'issuing' },
    issue: { write: 'issuing' },
    getById: { read: 'issuing' },
    // MUT-924 (ADR-552): a document's clearances, read like the document.
    clearances: { read: 'issuing' },
    // MUT-1953 (ADR-556): the number granted for an issue request, kept before the issue's transaction.
    allocationGrant: { read: 'issuing' },
    issuedByKey: { read: 'issuing' },
    saveAllocationGrant: { write: 'issuing' },
    orphanedAllocationGrants: 'operator',
    // MUT-1952 (ADR-560): a held issue and its decision. The owner's own door; the accountant's routes run beneath the guard after their grant check.
    saveAllocationHold: { write: 'issuing' },
    allocationHold: { read: 'issuing' },
    allocationHolds: { read: 'issuing' },
    // MUT-2542: the desk's Waiting for you, over the client books of the accountant's own session, like searchAcross.
    allocationHoldsAcross: 'sessionOnly',
    openHoldsForEntries: { read: 'issuing' },
    decideAllocationHold: { write: 'issuing' },
    // MUT-709: whether a receipt stands on a payment; asked by every route that may reverse one, whoever calls it.
    moneyDocumentOn: 'read',
    invoiceDocumentOn: 'read',
    linkedDocuments: 'read',
    documentedReceivables: 'read',
    paidByOf: { read: 'issuing' },
    list: { read: 'issuing' },
    inRange: { read: 'issuing' },
    inRangePage: { read: 'issuing' },
    countInRange: { read: 'issuing' },
    recordCopy: { write: 'issuing' },
    // MUT-1184: SEND copies and the consent log.
    recordSend: { write: 'issuing' },
    recordConsent: { write: 'issuing' },
    // MUT-1435: the delivery state of an emailed copy; the provider's webhook writes it on the unguarded store.
    deliveryOf: { read: 'issuing' },
    saveDelivery: { write: 'issuing' },
    applyDeliveryEvent: 'operator',
    latestConsent: { read: 'issuing' },
    consentHistory: { read: 'issuing' },
    copiesOf: { read: 'issuing' },
    // MUT-641: the signed original, kept once.
    getOriginalPdf: { read: 'issuing' },
    originalCopyIndex: { read: 'issuing' },
    keepOriginalPdf: { write: 'issuing' },
    // MUT-2800: which originals went out, and those that never arrived.
    originalsOf: { read: 'issuing' },
    markOriginalsUndelivered: { write: 'issuing' },
    copyMarkOf: { read: 'issuing' },
    // MUT-2799: documents still without an allocation number, and the numbers added later.
    allocationCandidates: { read: 'issuing' },
    recordClearance: { write: 'issuing' },
    clearanceReferences: { read: 'issuing' },
    gaps: { read: 'issuing' },
    // MUT-647: invoices issued elsewhere.
    attachExternal: { write: 'issuing' },
    liveExternal: { read: 'issuing' },
    listExternalBetween: { read: 'issuing' },
    getExternal: { read: 'issuing' },
    removeExternal: { write: 'issuing' },
  },
  // MUT-1599 (epic MUT-1586): internal notes. Anyone who opens the document reads and adds them (a read of issuing), so
  // the writes are a session's own act (`sessionOnly`: never an API key, a share link or an agent); the route keeps
  // edits and deletes to the author. An accountant passes only through ACCOUNTANT_NOTE_WRITES.
  documentNotes: {
    list: { read: 'issuing' },
    add: 'sessionOnly',
    edit: 'sessionOnly',
    remove: 'sessionOnly',
    restore: 'sessionOnly',
  },
  conversions: {
    create: { write: 'conversions' },
    getById: { read: 'conversions' },
    list: { read: 'conversions' },
    update: { write: 'conversions' },
    softDelete: { write: 'conversions' },
  },
  /**
   * MUT-270: a person's own view across every profile they belong to, so no single matrix domain fits — hence
   * `sessionOnly`, as the inbox. The route resolves the organizations from the person's memberships; an API key has
   * no person behind it and so no feed.
   */
  // MUT-575: clientActivity is an accountant's client-list stats (GET /v1/clients), read from their own session.
  entries: { list: 'sessionOnly', loggedDays: 'sessionOnly', settledOwedIds: 'sessionOnly', clientActivity: 'sessionOnly', clientDeskCounts: 'sessionOnly' },
  /**
   * MUT-358: a signed-in person's /v1/me reads the billing facts of their own profiles (`sessionOnly`: an API key has no
   * person behind it, and MUT-361's gate runs on sessions only). Grants, links and Stripe's mirror are written by the
   * operator and, from MUT-360, the webhook, both on the unguarded store.
   */
  billing: {
    // MUT-731 (ADR-284): the server's STARTER_PLAN, a value, not a call (the guard never sees it called).
    starterPlan: 'read',
    // MUT-1102 (ADR-388): the server's PILOT_END, a value like starterPlan.
    pilotEnd: 'read',
    // MUT-2812: the server's MALAFAT_PAYS, a value like starterPlan.
    malafatPays: 'read',
    // MUT-734: the server's PAID_BUSINESS_CAPS, a value like starterPlan.
    paidBusinessCaps: 'read',
    // MUT-733: the server's PAID_HARD_CAPS, a value; the gift is the payer's own, read for a stamp and taken by the route.
    paidHardCaps: 'read',
    overCapGiftOf: 'sessionOnly',
    claimOverCapGift: 'sessionOnly',
    factsFor: 'sessionOnly',
    // MUT-731: the owner's businesses for the Starter business cap, read beside factsFor (coverage.ts).
    ownedBusinessesOf: 'sessionOnly',
    // MUT-731: the person's own Starter choices and the one-time Solo trial; the routes pass the session's user.
    chooseStarter: 'sessionOnly',
    setActiveBusinesses: 'sessionOnly',
    paidTrialOf: 'sessionOnly',
    markPaidTrialOffered: 'sessionOnly',
    pilotWelcomeSeenOf: 'sessionOnly',
    // MUT-752: the paid-cap rule asks it beside overCapGiftOf, for the payer of the write.
    hasLivePilot: 'sessionOnly',
    // MUT-1275: read beside it for the payer of the write and of GET /v1/billing.
    pilotDocumentsAllowanceOf: 'sessionOnly',
    markPilotWelcomeSeen: 'sessionOnly',
    // MUT-777: the tester's own yes (the route passes the session's user); the operator's grant records it on their behalf.
    // MUT-1215: the person's own first sight of the grace's end (the route passes the session's user).
    pilotDroppedSeenOf: 'sessionOnly',
    markPilotDroppedSeen: 'sessionOnly',
    pilotWatchConsentOf: 'sessionOnly',
    markPilotWatchConsent: 'sessionOnly',
    // MUT-362: Settings › Billing reads the person's own account; the route passes the session's user, never a parameter.
    summaryOf: 'sessionOnly',
    // MUT-532: the person's own pause, stay offer and cancel; the route passes the session's user, never a parameter.
    retentionEventsOf: 'sessionOnly',
    claimRetentionEvent: 'sessionOnly',
    releaseRetentionEvent: 'sessionOnly',
    endRetentionEventEarly: 'sessionOnly',
    // MUT-734: the person's own plan change; the route passes the session's user (the sync settles them unguarded).
    planChangesOf: 'sessionOnly',
    recordPlanChange: 'sessionOnly',
    settlePlanChange: 'sessionOnly',
    setTrialStart: 'operator',
    // MUT-419: the daily trial-mail run (the job and the operator), on the unguarded store.
    trialMailCandidates: 'operator',
    accountantTrialCandidates: 'operator',
    offerRenewalCandidates: 'operator',
    // MUT-1356: the daily card-trial reminders (inside the trial-mail run).
    cardTrialCandidates: 'operator',
    // MUT-533: the hourly failed-card mail run.
    pastDueCandidates: 'operator',
    // MUT-534: the daily come-back run.
    comebackCandidates: 'operator',
    // MUT-1102 (ADR-388): the pilot-end jobs write the notices (MUT-1104, MUT-1107) and the operator's list reads them
    // (MUT-1108), all on the unguarded store.
    recordPilotEndNotice: 'operator',
    pilotEndNoticesOf: 'operator',
    pilotEndCandidates: 'operator',
    // MUT-1103 (ADR-388): the signed-in tester's own recap, read for GET /v1/billing (the route picks the profiles).
    pilotRecapCounts: 'sessionOnly',
    // MUT-535: the monthly summary run only (a job on the unguarded store).
    monthlySummaryCandidates: 'operator',
    createGrant: 'operator',
    revokeGrant: 'operator',
    getGrant: 'operator',
    setGrantAllowance: 'operator',
    setGrantEnd: 'operator',
    listGrants: 'operator',
    // MUT-1352: an accountant's Change length and desk read; replaceGrant replaces only a trial the same accountant gave.
    replaceGrant: 'provision',
    grantsOfUsers: 'provision',
    linkAccount: 'operator',
    getAccount: 'operator',
    getSubscription: 'operator',
    listAccounts: 'operator',
    saveAccount: 'operator',
    saveSubscription: 'operator',
    // MUT-702 Part B: the Stripe sync records the Solo trial used, as it writes the subscription.
    markPaidTrialUsed: 'operator',
    beginStripeEvent: 'operator',
    finishStripeEvent: 'operator',
    pruneStripeEvents: 'operator',
  },
  /**
   * MUT-359: only server code reaches the mail send log and the suppression list: the mailer and the Resend webhook,
   * both built on the unguarded store. No principal's request may (a key could otherwise stop mail to an address or
   * wipe the cap ledger).
   */
  email: { isSuppressed: 'operator', suppress: 'operator', claimDelivery: 'operator', sentKeys: 'operator', recentOutcomes: 'operator', finishDelivery: 'operator', pruneDeliveries: 'operator', countDeliveries: 'operator' },
  /**
   * MUT-559 (ADR-245): an owner invites, lists and revokes from their session (the route checks they own the profile);
   * an accountant accepts, leaves and reads their clients from theirs. The public invite routes and selectProfile's
   * lookup and "last viewed" stamp run on the store beneath the guard, so those methods are refused to every principal.
   */
  // MUT-763: `create` and `approvalOf` are the approved accountant's own session (create re-checks the approval inside
  // its transaction); the operator stamps the approval, and the claim step reads the origin and the setup link, all below the guards.
  provision: { create: 'provision', recordConsent: 'provision', approvalOf: 'provision', countCreatedSince: 'provision', countLookupsSince: 'provision', setApproval: 'operator', originOf: 'operator', setupLinkOf: 'operator', listUnclaimed: 'operator', reissue: 'provision', failClaimCode: 'operator', claimOf: 'operator', setMailStatus: 'provision', countReissuesSince: 'provision', customersOf: 'provision', unclaimedCustomerOf: 'provision', sweepRows: 'operator', remindedStages: 'operator', expireUnclaimed: 'operator' },
  /**
   * MUT-306: an owner invites, resends, revokes and lists from their session (the route checks they are the firm's
   * OWNER); the invitee lists theirs, accepts and declines from theirs. The public check and signup run on the store
   * beneath the guard, so `findByDigest` and `signup` are refused to every principal.
   */
  firmInvitations: {
    create: 'sessionOnly',
    resend: 'sessionOnly',
    revoke: 'sessionOnly',
    listPending: 'sessionOnly',
    listPendingForEmail: 'sessionOnly',
    findById: 'sessionOnly',
    decide: 'sessionOnly',
    findByDigest: 'operator',
    signup: 'operator',
  },
  accountantGrants: {
    invite: 'sessionOnly',
    listByOrganization: 'sessionOnly',
    listLeft: 'sessionOnly',
    // MUT-2781: asked by the invite routes, after they have checked the owner.
    lastEnded: 'sessionOnly',
    findByDigest: 'sessionOnly',
    findActive: 'sessionOnly',
    listActiveByAccountant: 'sessionOnly',
    // MUT-575: the accountant's client books and Remove, from their own session (like `leave`).
    listForAccountant: 'sessionOnly',
    setContactPhone: 'sessionOnly',
    // MUT-1725: the owner's write switch on a grant (the route checks ownership, like revoke).
    setCanWrite: 'sessionOnly',
    dismiss: 'sessionOnly',
    accept: 'sessionOnly',
    // MUT-565: selectProfile's rank read runs on the store beneath the guard (like the view stamp).
    countActiveBefore: 'operator',
    signupAndAccept: 'operator',
    // MUT-2892: opened from the public waiting route, beneath the guard; never by a signed-in request.
    openTeamInvite: 'operator',
    revoke: 'sessionOnly',
    leave: 'sessionOnly',
    touchViewed: 'operator',
    // MUT-1547 (ADR-512): the person's own office, from their session (the desk's key, and set-up adopting one).
    officeOf: 'sessionOnly',
    adoptOffice: 'sessionOnly',
    findActiveViaOffice: 'sessionOnly',
    listForOffice: 'sessionOnly',
    officeMembershipOf: 'sessionOnly',
    // MUT-2001: the accountant's own invites by their verified address, read and declined on the desk.
    listInvitesToEmail: 'sessionOnly',
    findInviteTo: 'sessionOnly',
    declineInvite: 'sessionOnly',
  },
  /**
   * MUT-1098 (ADR-387): the main owner invites and cancels, and the invitee accepts, from their own session (the routes
   * check who may). /v1/me and the profile responses list a profile's invites. The public pair (decline, signup from
   * the link) runs on the store beneath the guard, so those methods are refused to every principal.
   */
  ownerInvites: {
    invite: 'sessionOnly',
    findByDigest: 'sessionOnly',
    // Read like memberships.listOwnersOf: GET /v1/me builds it for every principal that may read /v1/me.
    listFor: 'read',
    accept: 'sessionOnly',
    end: 'sessionOnly',
    signupAndAccept: 'operator',
    decline: 'operator',
    // MUT-834: the main owner asks, and the receiver takes over or declines, from their own session (the routes check who).
    requestHandover: 'sessionOnly',
    answerHandover: 'sessionOnly',
  },
  /**
   * MUT-782 (ADR-343): VAT periods. The client's Done and reads go through their own session (the route checks they own the
   * profile); the accountant's two writes are session-only routes under /v1/clients on the store beneath the guard, so an
   * accountant principal on a profile (read-only, ADR-245) reaches none of them. The daily sweep is the operator's door.
   */
  /**
   * MUT-308 (ADR-360): a firm's bills and bill payments, a session-only domain like expenses (Malafat's key has `none`).
   * The routes check firm features themselves; the payment posts expenses inside its own transaction.
   */
  bills: {
    create: { write: 'bills' },
    // MUT-1468: an expense made a bill (it also deletes the expense, under the bills write: SUBMITTER none).
    createFromExpense: { write: 'bills' },
    getById: { read: 'bills' },
    list: { read: 'bills' },
    // MUT-2014: `count=only` on the list.
    count: { read: 'bills' },
    openBills: { read: 'bills' },
    // MUT-1197: the accountant's desk counts, read from his own session like entries.clientDeskCounts.
    overdueCounts: 'sessionOnly',
    update: { write: 'bills' },
    softDelete: { write: 'bills' },
    receipts: { read: 'bills' },
    receiptIdsOf: { read: 'bills' },
    // MUT-2177 (ADR-643): a paper is filed on, and taken off, a bill under the bills write.
    fileReceipt: { write: 'bills' },
    unfileReceipt: { write: 'bills' },
    allocationsOfBill: { read: 'bills' },
    recordPayment: { write: 'bills' },
    findPaymentByClientRequestKey: { read: 'bills' },
    getPayment: { read: 'bills' },
    listPayments: { read: 'bills' },
    reversePayment: { write: 'bills' },
  },
  // MUT-1800 (ADR-529): supplier credits are a business's books beside its bills: the same domain and the same roles.
  supplierCredits: {
    create: { write: 'bills' },
    getById: { read: 'bills' },
    findByReceipt: { read: 'bills' },
    list: { read: 'bills' },
    apply: { write: 'bills' },
    keep: { write: 'bills' },
    reverseApplication: { write: 'bills' },
    ofBill: { read: 'bills' },
    // An expense's detail lists its credits, read where expenses are (a Malafat key reads expenses, never bills).
    ofExpense: { read: 'expenses' },
    leftForVendor: { read: 'bills' },
    candidates: { read: 'bills' },
    // MUT-1810: spend reports read it beside expenses.
    expenseCreditsBetween: { read: 'expenses' },
  },
  // MUT-1072 (epic MUT-1067): a person's own senders, from their session on the /v1/receipt-email routes (the routes
  // check the profile: theirs to write, or a client's under an active grant). The public verify and the intake (MUT-1073)
  // run on the store beneath the guard, so those reads are refused to every principal.
  receiptEmailSenders: {
    introSeenOf: 'sessionOnly',
    markIntroSeen: 'sessionOnly',
    enabledOf: 'sessionOnly',
    setEnabled: 'sessionOnly',
    markFirstEmailApproved: 'sessionOnly',
    listForUser: 'sessionOnly',
    listOthersForOrganizations: 'sessionOnly',
    getById: 'sessionOnly',
    findByTokenDigest: 'operator',
    findVerifiedByKey: 'operator',
    add: 'sessionOnly',
    reissue: 'sessionOnly',
    verify: 'operator',
    setProfile: 'sessionOnly',
    disable: 'sessionOnly',
    restore: 'sessionOnly',
    remove: 'sessionOnly',
  },
  // MUT-2001 (ADR-626): an accountant's requests from their session (each call keyed by their id), and the person's
  // answers from theirs (keyed by their id and verified address). Anonymising at closure runs beneath the guard.
  accountantRequests: {
    create: 'sessionOnly',
    getForAccountant: 'sessionOnly',
    listForAccountant: 'sessionOnly',
    cancel: 'sessionOnly',
    resend: 'sessionOnly',
    listPendingForTarget: 'sessionOnly',
    accept: 'sessionOnly',
    decline: 'sessionOnly',
    anonymiseForTarget: 'operator',
  },
  // MUT-980 (epic MUT-977): an accountant's own templates, from their session on the /v1/clients routes; each call carries
  // the caller's own id, so someone else's template reads as not found.
  accountantMessageTemplates: {
    list: 'sessionOnly',
    get: 'sessionOnly',
    create: 'sessionOnly',
    update: 'sessionOnly',
    archive: 'sessionOnly',
    getOfficeName: 'sessionOnly',
    setOfficeName: 'sessionOnly',
  },
  // MUT-981 (epic MUT-977): accountant messages. The accountant's sends and the client's own messages and mutes go through
  // their own session, each call keyed by the caller's id (someone else's reads as not found). The dispatcher (a job)
  // and the retention prune run on the store beneath the guard. MUT-1715: GET /v1/me's unread count reads the threads.
  accountantMessages: {
    createSend: 'sessionOnly',
    getSend: 'sessionOnly',
    listSends: 'sessionOnly',
    rowsOf: 'sessionOnly',
    cancel: 'sessionOnly',
    cadenceOf: 'sessionOnly',
    pendingOf: 'sessionOnly',
    recordTest: 'sessionOnly',
    claimDue: 'operator',
    materialize: 'operator',
    claimDeliveries: 'operator',
    finishDelivery: 'operator',
    retry: 'sessionOnly',
    listMutes: 'sessionOnly',
    setMute: 'sessionOnly',
    mutedAmong: 'sessionOnly',
    pendingPushTimes: 'sessionOnly',
    prune: 'operator',
    // MUT-1711: a thread write records its deliveries and reads blocks on the writer's own session; the old client routes
    // map an old id through the same session (MUT-1715).
    recordDeliveries: 'sessionOnly',
    coveredNotices: 'sessionOnly',
    blockedAmong: 'sessionOnly',
    setBlock: 'sessionOnly',
    threadMessageIdOf: 'sessionOnly',
  },
  // MUT-992 (epic MUT-989, ADR-395, ADR-396): a business's employees and their files. Session only, whoever's door: the
  // owner's (/v1/profiles/{id}/payroll, ownedProfileOf) and the accountant's (/v1/clients/{id}/payroll, an ACTIVE grant)
  // check who may act before any call. An API key, an MCP agent, and every read-only guard (an accountant or a share
  // link on a profile route, a period download) are refused here, below the routes, whatever a route might ask.
  // MUT-1882: the people directory, for a partner app's key (`people:read` / `people:write`); never a session's door.
  directory: {
    create: { write: 'people' },
    update: { write: 'people' },
    get: { read: 'people' },
    list: { read: 'people' },
    listEvents: { read: 'people' },
  },
  payroll: {
    createEmployee: 'sessionOnly',
    updateEmployee: 'sessionOnly',
    deleteEmployee: 'sessionOnly',
    getEmployee: 'sessionOnly',
    listEmployees: 'sessionOnly',
    countActiveEmployees: 'sessionOnly',
    listItems: 'sessionOnly',
    itemsOf: 'sessionOnly',
    setItemStatus: 'sessionOnly',
    startFile: 'sessionOnly',
    getFile: 'sessionOnly',
    completeItemFile: 'sessionOnly',
    listFiles: 'sessionOnly',
    recordIdView: 'sessionOnly',
    // MUT-993: the owner's and the accountant's link writes and read; the public routes look a token up on the store
    // beneath the guard (no person, the token stands in), so the lookup is refused under every guard.
    createUploadLink: 'sessionOnly',
    revokeUploadLinks: 'sessionOnly',
    currentUploadLink: 'sessionOnly',
    findUploadLinkByDigest: 'operator',
    // MUT-994: payslips: the accountant's writes and both doors' reads, and the desk's month status.
    completePayslip: 'sessionOnly',
    getPayslip: 'sessionOnly',
    listLivePayslips: 'sessionOnly',
    withdrawPayslip: 'sessionOnly',
    monthStatusOf: 'sessionOnly',
    // MUT-1575 (ADR-628): the payslip-to-salary-expense link, its candidates and Books check R16's read.
    linkPayslipExpense: 'sessionOnly',
    salaryCandidates: 'sessionOnly',
    salariesWithoutPayslip: 'sessionOnly',
    employeesByIdDigest: 'sessionOnly',
    // MUT-1147: the retention sweep is a job on the store beneath the guard (no person), refused under every guard.
    listPurgeable: 'operator',
    claimForPurge: 'operator',
    listFileKeys: 'operator',
    purgeEmployee: 'operator',
  },
  // MUT-2431 (ADR-780): filed hours. payroll/hours/ runs beneath the guard (the app has no person, and the reader's rule is its
  // own), so every guard refuses every principal: a session of the business, a key, an agent, a share link.
  payrollHours: { file: 'operator', list: 'operator', untold: 'operator', tell: 'operator', sealedFor: 'operator', filedTo: 'operator', waiting: 'operator', recordView: 'operator' },
  // MUT-1901 (epic MUT-1884): Form 101. The owner's and the accountant's reads are session only (their doors check payroll
  // access first); the employee's writes (MUT-1902) run beneath the guard with the invitation standing in, so every guard
  // refuses them.
  form101: {
    getVersion: 'sessionOnly',
    listVersions: 'sessionOnly',
    listAttachments: 'sessionOnly',
    lastAccepted: 'operator',
    createVersion: 'operator',
    updateDraft: 'operator',
    lock: 'operator',
    // MUT-1903's review (the owner's and the accountant's doors check payroll access first).
    decide: 'sessionOnly',
    listQueue: 'sessionOnly',
    // MUT-2542: the desk's Waiting for you, over the client books of the accountant's own session.
    listQueueAcross: 'sessionOnly',
    // MUT-1903: the Books check's MISSING_FORM_101 reads which years are covered, under whatever guard runs the check.
    acceptedYears: 'read',
    putAttachment: 'operator',
    // MUT-1903: the review keeps the signed PDF through the session's guard as well as the employee's door.
    completeFiles: 'sessionOnly',
    // MUT-1902: the owner's and the accountant's invitation writes and read; the employee's door beneath the guard.
    createInvitation: 'sessionOnly',
    currentInvitation: 'sessionOnly',
    revokeInvitations: 'sessionOnly',
    findInvitationByDigest: 'operator',
    getInvitation: 'operator',
    updateInvitation: 'operator',
  },
  // MUT-1406 (epic MUT-1400, ADR-474): a business profile's tax identity. Session only, whoever's door: the owner's
  // (/v1/profiles/{id}/tax-identity, ownedProfileOf) and the accountant's (MUT-1410) check who may act before any call.
  // The ID backfill is a job on the store beneath the guard (no person), refused under every guard.
  taxIdentities: {
    get: 'sessionOnly',
    // MUT-1407: the accountant's client list reads its rows' identities in one call.
    listOf: 'sessionOnly',
    // /v1/me's taxIdentityState: two stamps per profile the person is in, under whatever guard reads Me.
    statesOf: 'read',
    put: 'sessionOnly',
    markLater: 'sessionOnly',
    markOwnerSeen: 'sessionOnly',
    // MUT-1853 (ADR-541): issuing reads whether the profile's identity is complete (never a number), for whoever issues there.
    issuingFactsOf: 'read',
    // MUT-1853 (Q4): a bookkeeper's reminder to the owners; the route checks the role.
    claimOwnerReminder: 'sessionOnly',
    listIdBackfill: 'operator',
    setBackfilledId: 'operator',
  },
  // MUT-1164 (epic MUT-1162): a business profile's accounting-export card map. Session only, whoever's door: the routes
  // (/v1/profiles/{id}/accounting-export, owner, co-owner or an ACTIVE accountant grant) check who may act before any call.
  accountingExport: {
    getCardMap: 'sessionOnly',
    putCardMap: 'sessionOnly',
  },
  // MUT-1280 (epic MUT-1277): the books, chart and mappings. A person's session only: the routes (general-ledger/access.ts)
  // admit an accountant with an ACTIVE grant or a firm's Bookkeeper before any call.
  generalLedger: {
    read: 'sessionOnly',
    change: 'sessionOnly',
    listEntries: 'sessionOnly',
    getEntry: 'sessionOnly',
    // MUT-1281: the replay and books check only, on the store beneath the guard.
    sync: 'operator',
    // MUT-1284: books check only, on the store beneath the guard.
    audit: 'operator',
    manual: 'sessionOnly',
    reportLines: 'sessionOnly',
    // MUT-1290: the partner door (its own credential checks) and a saved mapping's release, both beneath the guard.
    partner: 'operator',
    // MUT-1283: the replay's job and the operator's dry run.
    replay: 'operator',
    heldPartnerEvents: 'sessionOnly',
  },
  // MUT-1407 (epic MUT-1400, ADR-474): an accountant's client numbers, notes and ranges. Session only; the routes check the
  // ACTIVE grant (clientReadable) before any call. markIdentitySeen is MUT-1410's.
  // MUT-1725 (ADR-512 d5): the office writer of record. `note` runs only beneath the guard (the accountant guard's
  // `after`, on the base store), never from a route; the serializers' read is a read of the profile's own rows.
  officeEntries: {
    note: 'operator',
    listFor: 'read',
  },
  clientRecords: {
    get: 'sessionOnly',
    listFor: 'sessionOnly',
    put: 'sessionOnly',
    markIdentitySeen: 'sessionOnly',
    setManager: 'sessionOnly',
    managedBy: 'sessionOnly',
    reassignManager: 'sessionOnly',
    dropMember: 'sessionOnly',
    allClientsOf: 'sessionOnly',
    setAllClients: 'sessionOnly',
    payrollAllowed: 'sessionOnly',
    setPayrollAllowed: 'sessionOnly',
    payrollAllowedIn: 'sessionOnly',
    // MUT-1726: the office links a client book to a customer on its books; a customer read names the client book it bills
    // (a read of the profile's own rows: the office's).
    setCustomerLink: 'sessionOnly',
    clientsOfCustomers: 'read',
    rangesOf: 'sessionOnly',
    setRanges: 'sessionOnly',
  },
  // MUT-1073 (epic MUT-1067): the intake, its release and its clean-up run on the store beneath the guard (a job, not a
  // person); a person reads only their own Recent emails (GET /v1/receipt-email/arrivals, keyed by their own id).
  inboundEmails: {
    start: 'operator',
    getById: 'operator',
    // MUT-1143: the original email behind a receipt: any reader of the profile (the route checks the receipt came by email).
    keptOriginal: 'read',
    orderSeen: 'operator',
    file: 'operator',
    settle: 'operator',
    listForUser: 'sessionOnly',
    listHeld: 'operator',
    listHeldExpired: 'operator',
    listStuck: 'operator',
    deleteOutcomeRowsBefore: 'operator',
    receiptIdsOf: 'sessionOnly',
    // MUT-1088: the task keeps Gmail's confirmation and the daily job drops expired ones; a person reads and dismisses
    // their own (keyed by their own id).
    saveGmailConfirmation: 'operator',
    listGmailConfirmations: 'sessionOnly',
    dismissGmailConfirmation: 'sessionOnly',
    deleteExpiredGmailConfirmations: 'operator',
  },
  // MUT-950: the rows are read by every metered write (the usage stamp), whoever the principal; changes are the operator's;
  // "change seen" is a signed-in person's own state.
  // MUT-1093: past ECB rates are public market data, read and cached by the server's books check, never by a person's request.
  fxDaily: { get: 'operator', put: 'operator' },
  // MUT-667 (ADR-544): Bank of Israel representative rates are public reference data. A document in a foreign currency
  // reads one at issue (and the preview), and what the Bank answered is stored then: bookkeeping any request may do.
  representativeRates: { latestOnOrBefore: 'read', putMany: 'control' },
  // MUT-1060 (ADR-432): a run reads the profile's expenses and receipts (expenses domain). Its own rows are derived
  // bookkeeping, not ledger data, so starting and finishing a run is `control` (an accountant may run a client's check;
  // the routes are PERSON only and decide who may). Applying a finding (MUT-1094) writes through the expense routes' methods.
  booksCheck: {
    snapshot: { read: 'expenses' },
    // MUT-1364 (R8, ADR-502): the rows of the person's other profiles that can match; the run passes siblings.ts's set only.
    siblingRows: { read: 'expenses' },
    dismissals: { read: 'expenses' },
    startRun: 'control',
    finishRun: 'control',
    failRun: 'control',
    latest: { read: 'expenses' },
    newestRun: { read: 'expenses' },
    openFindingsForReceipts: { read: 'expenses' },
    // MUT-1061: the batch job and the sweep run beneath the guard; a person reads their own batch's summary.
    getRun: { read: 'expenses' },
    findingsOfRun: { read: 'expenses' },
    runForBatch: { read: 'expenses' },
    batchReceipts: { read: 'expenses' },
    settledBatchesWithoutRun: 'operator',
    // MUT-1094: applying, dismissing, Fix all and Undo write the profile's expenses and receipts (an accountant's
    // read-only grant and a submitter are refused here as everywhere).
    getFinding: { read: 'expenses' },
    versionsOf: { read: 'expenses' },
    markApplied: { write: 'expenses' },
    setFindingStatus: { write: 'expenses' },
    dismiss: { write: 'expenses' },
    // MUT-1062: Restore drops a dismissal; the dismissed list reads.
    undismiss: { write: 'expenses' },
    dismissedFindings: { read: 'expenses' },
    inverseOf: { read: 'expenses' },
    createFixAll: { write: 'expenses' },
    getFixAll: { read: 'expenses' },
    markFixAllUndone: { write: 'expenses' },
    // MUT-2819: a resolution and its Undo.
    commit: { write: 'expenses' },
    deleteReceipt: { write: 'expenses' },
    restoreReceipt: { write: 'expenses' },
    unfileReceipt: { write: 'expenses' },
    deleteExpense: { write: 'expenses' },
    restoreExpense: { write: 'expenses' },
    // MUT-1219: what the views draw of the records a finding names (an accountant's narrowed by accountantExpenseView).
    subjects: { read: 'expenses' },
    receiptsDuePurge: 'operator',
    markReceiptPurged: 'operator',
  },
  planLimits: {
    rows: 'read',
    apply: 'operator',
    seenAtOf: 'sessionOnly',
    markSeen: 'sessionOnly',
  },
  vatPeriods: {
    settingOf: 'sessionOnly',
    // MUT-603 (ADR-382): the owner's rhythm, from the owner's own session (the route checks ownership).
    rhythmOf: 'sessionOnly',
    setOwnerRhythm: 'sessionOnly',
    setKind: 'sessionOnly',
    sweepTargets: 'operator',
    announce: 'operator',
    recordOf: 'sessionOnly',
    // MUT-2519: the owner's year of months (the route checks ownership).
    recordsOf: 'sessionOnly',
    viewsOf: 'sessionOnly',
    latestOf: 'sessionOnly',
    confirmedOf: 'sessionOnly',
    handedOverOf: 'sessionOnly',
    markDone: 'sessionOnly',
    review: 'sessionOnly',
    markFollowUpSent: 'operator',
  },
  /**
   * MUT-560 (ADR-247): an owner creates, lists and revokes share links from their session (the route checks they own
   * the profile). The public link routes and shareLinkAccess read and stamp on the store beneath any guard, so those
   * methods are refused to every principal, like the accountant invite's public pair.
   */
  shareLinks: {
    create: 'sessionOnly',
    listRecentByOrganization: 'sessionOnly',
    revoke: 'sessionOnly',
    findByTokenDigest: 'operator',
    findViewerByDigest: 'operator',
    recordFailedPin: 'operator',
    addOrRotateViewer: 'operator',
    touchOpened: 'operator',
    touchViewer: 'operator',
    // MUT-382: the hourly purge job's sweep of ended links' viewers.
    deleteEndedViewers: 'operator',
  },
  /**
   * MUT-665: an owner creates, lists, turns off and restores statement links from their session (the route checks they
   * own the profile); the accountant print reads the live one for its QR (`findLive`, a read). The public page reads
   * and counts opens on the store beneath any guard, so those methods are refused to every principal.
   */
  statementLinks: {
    create: 'sessionOnly',
    listLive: 'sessionOnly',
    getById: 'sessionOnly',
    findLive: 'read',
    revoke: 'sessionOnly',
    restore: 'sessionOnly',
    findByTokenDigest: 'operator',
    recordOpen: 'operator',
    // MUT-2274: a send's snapshot of the ways to pay, from the owner's or bookkeeper's session (MUT-2275 wires it).
    setPay: 'sessionOnly',
  },
  /** MUT-2008: repeat schedules are issuing data: who may issue writes them (the route checks the role); accountants read. */
  /** MUT-2545: quotes not sent yet, from the session of who may issue (the route checks); an accountant never reads them. */
  // MUT-2546 (ADR-765): the one search, each kind in the domain its list reads. The scopes it is given are the server's own
  // (search/access.ts); a submitter's and an accountant's are narrowed again below, like their expense lists.
  search: {
    customers: { read: 'customers' },
    suppliers: { read: 'expenses' },
    projects: { read: 'projects' },
    matters: { read: 'projects' },
    quotes: { read: 'issuing' },
    // A quote not sent yet, as `quoteDrafts`: no accountant's.
    quoteDrafts: 'sessionOnly',
    documents: { read: 'issuing' },
    expenses: { read: 'expenses' },
    bills: { read: 'bills' },
    cheques: { read: 'payments' },
    owedBy: { read: 'payments' },
    toPayTo: { read: 'bills' },
  },
  quoteDrafts: { create: 'sessionOnly', get: 'sessionOnly', list: 'sessionOnly', update: 'sessionOnly', remove: 'sessionOnly' },
  repeatSchedules: {
    create: { write: 'issuing' },
    get: { read: 'issuing' },
    list: { read: 'issuing' },
    update: { write: 'issuing' },
    occurrencesOf: { read: 'issuing' },
    skip: { write: 'issuing' },
  },
  /**
   * MUT-2010: who may issue creates and revokes a quote's link and marks it accepted (the route checks the issuing role);
   * a quote's read carries its acceptance (`acceptancesOf`, a read). The public page reads, counts opens and records a
   * customer's acceptance on the store beneath any guard, so those methods are refused to every principal.
   */
  /**
   * MUT-2012 (ADR-656): an owner's business papers, from their session (the route checks they own the profile; staff
   * are refused there); an accountant reads them through the attachments read. The public page, the reminders sweep
   * and the purge run on the store beneath any guard.
   */
  businessPapers: {
    startFile: 'sessionOnly',
    getFile: { read: 'attachments' },
    completeFile: 'sessionOnly',
    current: { read: 'attachments' },
    getById: { read: 'attachments' },
    versionOf: { read: 'attachments' },
    fileOf: { read: 'attachments' },
    history: { read: 'attachments' },
    // MUT-2400: the profile's copies of custom types; written beneath the guard by the route that checks the office's write.
    types: { read: 'attachments' },
    saveType: 'sessionOnly',
    // MUT-2398: the office's list, across its clients; only the routes that check the office, and Makhzan's webhook.
    openTypesReading: 'operator',
    applyTypesReading: 'operator',
    put: 'sessionOnly',
    patch: 'sessionOnly',
    remove: 'sessionOnly',
    restore: 'sessionOnly',
    createLink: 'sessionOnly',
    liveLinks: 'sessionOnly',
    revokeLink: 'sessionOnly',
    expiringBy: 'operator',
    markReminded: 'operator',
    purgeOld: 'operator',
    findLinkByDigest: 'operator',
    recordLinkOpen: 'operator',
  },
  /** MUT-2496 (ADR-822): what is owed to Makhzan of the papers. Refused to every principal: the job, the operator and the script run beneath any guard. */
  paperCopies: {
    again: 'operator',
    claimCopy: 'operator',
    claimErasure: 'operator',
    erasuresWaiting: 'operator',
    overview: 'operator',
    papersOf: 'operator',
    queue: 'operator',
    setSwitch: 'operator',
    settleCopy: 'operator',
    settleErasure: 'operator',
    switchOf: 'operator',
    toCopy: 'operator',
  },
  /**
   * MUT-2398 (ADR-774): documents an office asked for through Makhzan. Refused to every principal: the routes, which check
   * the grant and the office, the webhook and the sweep run on the store beneath any guard.
   */
  documentRequests: {
    start: 'operator',
    abandon: 'operator',
    get: 'operator',
    listFor: 'operator',
    listForClient: 'operator',
    getForClient: 'operator',
    counts: 'operator',
    findByMakhzanId: 'operator',
    applyReading: 'operator',
    remindInApp: 'operator',
    waitingForOffice: 'operator',
    markFileOpened: 'operator',
    markDeclineSeen: 'operator',
    filesOf: 'operator',
    claimFile: 'operator',
    storeFile: 'operator',
    settleFile: 'operator',
    addToPapers: 'operator',
    takeEvent: 'operator',
    claimEvent: 'operator',
    settleEvent: 'operator',
    pruneEvents: 'operator',
    dropUnsent: 'operator',
    dropOrphans: 'operator',
  },
  /** MUT-2689 (ADR-802): an office's lists and batches; the routes check the office and each client, the job the sender. */
  documentRequestBatches: {
    listsOf: 'operator',
    getList: 'operator',
    createList: 'operator',
    updateList: 'operator',
    deleteList: 'operator',
    create: 'operator',
    get: 'operator',
    clientsOf: 'operator',
    list: 'operator',
    nextWaiting: 'operator',
    settle: 'operator',
    hold: 'operator',
    again: 'operator',
    requestsOf: 'operator',
    openRequests: 'operator',
  },
  quoteLinks: {
    create: { write: 'issuing' },
    findLive: { read: 'issuing' },
    revokeLive: { write: 'issuing' },
    acceptancesOf: { read: 'issuing' },
    accept: { write: 'issuing' },
    removeOwnerAcceptance: { write: 'issuing' },
    changeRequestsOf: { read: 'issuing' },
    // MUT-2545: only the customer's page asks for changes, on the store beneath the guard.
    requestChanges: 'operator',
    findByTokenDigest: 'operator',
    recordOpen: 'operator',
  },
  /**
   * MUT-2274 (epic MUT-2005): the business's ways to pay sit with its Business details (issuing); a customer's choice is written with them
   * (MUT-2605) and read with the customer. Owners and co-owners write both (the routes check); accountants read. The public page reads beneath the guard.
   */
  payMethods: { get: { read: 'issuing' }, replace: { write: 'issuing' } },
  customerPayMethods: { get: { read: 'customers' }, set: { write: 'issuing' }, clear: { write: 'issuing' } },
  /**
   * MUT-314 (ADR-248): a period download's estimate and name lookups. Expense data (vendors, receipts), so an API key
   * never reaches them; every read-only guard (accountant, share link, the download stream) lets them through.
   */
  periodPack: { estimate: { read: 'expenses' }, names: { read: 'expenses' } },
  // MUT-643: refunds read like credits and allocations (statements, Received figures); only issuing writes them.
  refunds: { list: 'read' },
  // MUT-325: a person downloading their own profile's records; an API key has no person to download for.
  recordsExport: { profilePage: 'sessionOnly', inboxPage: 'sessionOnly', findExportableReceipt: 'sessionOnly', snapshot: 'sessionOnly' },
  // MUT-735 (ADR-281): the server writes usage on any principal's action (bookkeeping, like audit rows); a person reads
  // only their own counters (GET /v1/billing); the reports, the prune and the purge are the operator's.
  usage: {
    record: 'control',
    addRouteUsage: 'control',
    countersFor: 'sessionOnly',
    weekCountOf: 'sessionOnly',
    rollup: 'operator',
    standing: 'operator',
    people: 'operator',
    byProfile: 'operator',
    // MUT-757: the console's ticks; MUT-758: GET /v1/billing reads the person's own subject.
    firstEventsOf: 'sessionOnly',
    routeTotals: 'operator',
    prune: 'operator',
    purgeSubject: 'operator',
  },
  // MUT-780 (ADR-351): a person registers and removes their own phone's token; the sender and its pruning run on the
  // store beneath the guard.
  // MUT-603 (ADR-383): a person's own asks and preferences, and the counts their reminders read (the routes check
  // ownership of the profile); an API key has no person behind it. Nothing here is written from the job.
  reminders: {
    userPromptsOf: 'sessionOnly',
    profilePromptsOf: 'sessionOnly',
    answerUserPrompt: 'sessionOnly',
    takeMarketingAsk: 'sessionOnly',
    answerProfilePrompt: 'sessionOnly',
    prefsOf: 'sessionOnly',
    updatePrefs: 'sessionOnly',
    updatePrefsRaw: 'sessionOnly',
    periodCounts: 'sessionOnly',
    expenseEntryCounts: 'sessionOnly',
    ladderUsage: 'sessionOnly',
    unsortedCount: 'sessionOnly',
    overdueCustomerCount: 'sessionOnly',
    latestDeviceSessionId: 'sessionOnly',
  },
  // MUT-1002 (ADR-385): the sweep runs on the store beneath the guard; the prefs route reads the fallback zone.
  dailyCheckin: { candidates: 'operator', fallbackTimezoneOf: 'sessionOnly', loggedBetween: 'operator', expenseDaysAtLeast: 'sessionOnly', claimSend: 'operator', finishSend: 'operator', sendsOf: 'operator' },
  pushDevices: { register: 'sessionOnly', removeForSession: 'sessionOnly', listLive: 'operator', countLive: 'sessionOnly', removeByIds: 'operator' },
  // MUT-791: a statement is the profile's expense data (an API key never reaches it); the read job, its sweep and the
  // expiry run on the store beneath the guard.
  // MUT-2009 (ADR-671): imports of customers or suppliers are the profile's own records; the sweep reads and removes as a system job.
  contactImports: {
    create: { write: 'customers' },
    get: { read: 'customers' },
    markPreviewed: { write: 'customers' },
    claimCommit: { write: 'customers' },
    finishCommit: { write: 'customers' },
    expired: 'control',
    remove: { write: 'customers' },
  },
  bankStatementReads: {
    // MUT-1391: an agent's review, the sender's alone; the push and its claim are the sweep's.
    createAgentReview: { write: 'expenses' },
    getAgentReview: { read: 'expenses' },
    listAgentReviews: { read: 'expenses' },
    markAgentReviewOpened: { read: 'expenses' },
    listAgentPushDue: 'operator',
    claimAgentPush: 'operator',
    releaseAgentPush: 'operator',
    create: { write: 'expenses' },
    get: { read: 'expenses' },
    listFor: { read: 'expenses' },
    scheduleReads: { read: 'expenses' },
    remove: { write: 'expenses' },
    // MUT-792: suggestions and choices are the profile's expense data; an accountant reads, never writes.
    choices: { read: 'expenses' },
    saveChoices: { write: 'expenses' },
    priorRowKeys: { read: 'expenses' },
    // MUT-2550: a confirmed statement opened again: what each row became.
    rowEntries: { read: 'expenses' },
    recordRowKeys: { write: 'expenses' },
    accountTails: { read: 'expenses' },
    // MUT-1472: which card or bank account the statement is from.
    setPaymentAccount: { write: 'expenses' },
    // MUT-1135: Confirm and Undo write the books from a statement; an accountant reads, never confirms.
    confirm: { write: 'expenses' },
    confirmOf: { read: 'expenses' },
    // MUT-2558: which payment each row is (the route asks for `payments:read` first), and what other statements brought.
    confirmPayments: { read: 'expenses' },
    confirmedRows: { read: 'expenses' },
    undoConfirm: { write: 'expenses' },
    fileRemoved: { write: 'expenses' },
    claim: 'operator',
    saveWindow: 'operator',
    finish: 'operator',
    release: 'operator',
    listPendingForSweep: 'operator',
    listExpired: 'operator',
  },
  // MUT-507 (epic MUT-1294, ADR-448): the invoice inbox is income, so the payments domain. Only the owner's door reaches
  // it (the routes check it); the read job, its stored suggestion and the cleanup sweep act for no principal.
  incomeInvoices: {
    startUploads: { write: 'payments' },
    complete: { write: 'payments' },
    getById: { read: 'payments' },
    list: { read: 'payments' },
    counts: { read: 'payments' },
    directionCounts: { read: 'payments' },
    // MUT-2547 (ADR-762): Unassigned.
    countUnknown: { read: 'payments' },
    setUnknown: { write: 'payments' },
    saveEdited: { write: 'payments' },
    discard: { write: 'payments' },
    markMoved: { write: 'payments' },
    claimForApproval: { write: 'payments' },
    // Slice 4: the matcher's reads (GET /{id} recomputes the suggestion; the read job asks on the unguarded store).
    matchFacts: { read: 'payments' },
    // MUT-509: the client approval would use, for a page of items (the inbox's list and item reads).
    approvalClients: { read: 'payments' },
    claimRead: 'operator',
    releaseRead: 'operator',
    finishRead: 'operator',
    listPendingForSweep: 'operator',
    saveSuggestion: 'operator',
    listForCleanup: 'operator',
    removeForCleanup: 'operator',
    // Slice 6 (ADR-371): the AI fallback's read, the same job's second phase.
    markAiPending: 'operator',
    claimAiRead: 'operator',
    releaseAiRead: 'operator',
    finishAiRead: 'operator',
    listAiPendingForSweep: 'operator',
    // MUT-1297: the copies intake's dedupe and the read job's duplicate close act for no principal.
    existingContentHashes: 'operator',
    sameNumber: 'operator',
    closeAsDuplicate: 'operator',
  },
  // MUT-1297 (ADR-458): the profile's copies address is the inbox's (payments domain): its owner reads and changes it
  // through the settings routes; the intake, its holds and its upkeep run beneath the guard (a job, no principal).
  invoiceCopies: {
    liveAddress: { read: 'payments' },
    ensureAddress: { write: 'payments' },
    setEnabled: { write: 'payments' },
    replace: { write: 'payments' },
    replacedSince: { read: 'payments' },
    recent: { read: 'payments' },
    addressByLocalPart: 'operator',
    startEmail: 'operator',
    getEmail: 'operator',
    file: 'operator',
    fileUnread: 'operator',
    settle: 'operator',
    countSince: 'operator',
    listHeld: 'operator',
    listHeldExpired: 'operator',
    listStuck: 'operator',
    deleteRowsBefore: 'operator',
  },
  // MUT-507 slice 5: approving inbox items writes income (Owed, Received, credits, links): the payments domain.
  incomeInvoiceApprovals: {
    approve: { write: 'payments' },
    undoDaily: { write: 'payments' },
    walkInCustomerOf: { read: 'payments' },
  },
};

export interface StoreGuard {
  /** Throws the matrix's refusal when this request may not call `repo.method`. */
  assertCanCall(repo: string, method: string): void;
  /** MUT-2856: throws when this request may call `repo.method`, but not on what these arguments name (`seeOnlyGuard`). */
  assertArguments?(repo: string, method: string, args: readonly unknown[]): void;
  /** The arguments `repo.method` is called with on this request, when the guard narrows what it reads (absent: as given). */
  narrow?(repo: string, method: string, args: readonly unknown[]): unknown[];
  /**
   * MUT-1725: runs after `repo.method` resolved, with the store beneath the guard, before the caller sees the result:
   * the writing office's writer of record and audit rows (accountantStoreGuard). Absent: nothing.
   */
  after?(base: LedgerStore, repo: string, method: string, args: readonly unknown[], result: unknown): Promise<void>;
}

/**
 * An accountant sees only the expenses with a READY receipt on them: an expense with no document behind it is not a
 * book entry they can work from. Every expense read the accountant's request reaches is narrowed here, in the store,
 * so the list, a single expense (404), the totals and summaries, a group, the profile feed and a period download agree
 * on one set of expenses, whatever route asks. The owner's own reads are untouched. (The client list's activity counts,
 * read from the accountant's own session, apply the same rule in the store: `entries.clientActivity`.)
 */
export function accountantExpenseView(repo: string, method: string, args: readonly unknown[]): unknown[] {
  const withArg = (index: number, extra: Record<string, unknown>) => args.map((arg, i) => (i === index ? { ...(arg as object | undefined), ...extra } : arg));
  switch (`${repo}.${method}`) {
    case 'expenses.list':
    case 'expenses.totalsByCurrency':
    case 'expenses.countsByCategory':
    case 'expenses.supplierSummaries':
    case 'expenses.spentByVendor':
      return withArg(1, { withReceipt: true });
    case 'expenses.getById':
      return [args[0], args[1], { ...(args[2] as object | undefined), withReceipt: true }];
    // MUT-2546: every profile the search is given.
    case 'search.expenses':
    case 'search.suppliers':
      return [(args[0] as readonly object[]).map((scope) => ({ ...scope, withReceipt: true })), ...args.slice(1)];
    case 'entries.list':
      return withArg(1, { expensesWithReceipt: true });
    case 'periodPack.estimate':
      return withArg(1, { expensesWithReceipt: true });
    case 'booksCheck.subjects':
      return [args[0], args[1], args[2], { ...(args[3] as object | undefined), expensesWithReceipt: true }];
    // MUT-2547 (ADR-762): a file nobody recognised is no document of the books until it is assigned.
    case 'expenseReceipts.list':
    case 'expenseReceipts.countByFilingStatus':
      return [args[0], { ...(args[1] as object | undefined), unknown: false }, ...args.slice(2)];
    case 'expenseReceipts.getById':
      return [args[0], args[1], { ...(args[2] as object | undefined), unknown: false }];
    default:
      return [...args];
  }
}

/** The decision for one classified method, for a principal on a profile whose writer of record is `profileWriter`. */
export function storeRefusal(principal: Principal, profileWriter: ProfileWriter, access: MethodAccess, moneyRole?: MembershipRole | null, viaMalafat = false): ApiError | null {
  if (access === 'read' || access === 'control') return null;
  if (access === 'sessionOnly' || access === 'provision') return principal === 'session' ? null : principalNotAccepted();
  if (access === 'operator' || ('read' in access && !mayRead(principal, access.read))) {
    return principalNotAccepted();
  }
  if ('read' in access) return null;
  return mayWriteFor(principal, access.write, profileWriter, null, moneyRole, viaMalafat) ? null : writeRefusal(access.write, profileWriter, moneyRole);
}

function principalNotAccepted(): ApiError {
  return new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation does not accept this kind of credential');
}

/** MUT-305: the member's firm role on the selected profile and who they are, when roles apply there (`firmRoleOf`). */
export interface FirmMember {
  role: FirmRole;
  userId: string;
}

/**
 * The guard for an API key or a member's session. MUT-305 (ADR-099 D1, O7): with a firm role, a method the profile
 * allows is refused when the role takes it away (ROLE_NOT_PERMITTED; the profile's own refusal answers first), and a
 * role whose expenses cell is `own` has its reads and expense writes narrowed to its own rows (`ownRowsView`).
 * MUT-712: `moneyRole` is the membership role that decides money (`payments`, `capture`) on a Malafat firm.
 */
export function principalStoreGuard(principal: Principal, profileWriter: ProfileWriter, firm: FirmMember | null = null, moneyRole?: MembershipRole | null, viaMalafat = false): StoreGuard {
  // MUT-2856: the books are opened by the role itself; a person who manages the firm's money (moneyRole OWNER) is still its Bookkeeper.
  const roleFor = (domain: Domain | null) => (domain === 'ledger' && firm ? firm.role : moneyRole);
  const domainOf = (access: MethodAccess): Domain | null => (typeof access !== 'object' ? null : 'read' in access ? access.read : access.write);
  const guard: StoreGuard = {
    assertCanCall(repo, method) {
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (!access) throw new Error(`Unclassified store method ${repo}.${method}`);
      const refusal = storeRefusal(principal, profileWriter, access, roleFor(domainOf(access)), viaMalafat);
      if (refusal) throw refusal;
      const byRole = firm ? roleStoreRefusal(firm.role, (domain: Domain) => sessionAccessFor(domain, profileWriter, null, roleFor(domain), viaMalafat), repo, method, access) : null;
      if (byRole) throw byRole;
    },
  };
  return firm && roleCell('expenses', firm.role) === 'own' ? { ...guard, narrow: ownRowsView(firm.userId) } : guard;
}

/** MUT-2856: the one write a read makes under SEE: a profile's first categories (expenses/seed.ts), as SYSTEM. */
export const SEE_ONLY_WRITES: ReadonlySet<string> = new Set(['expenseCategories.seed']);

/** How deep `namesAny` looks for a profile id in a store call's arguments. */
const PROFILE_SEARCH_DEPTH = 4;

function namesAny(value: unknown, ids: ReadonlySet<string>, depth = 0): boolean {
  if (typeof value === 'string') return ids.has(value);
  if (depth > PROFILE_SEARCH_DEPTH || value === null || typeof value !== 'object' || value instanceof Date || ArrayBuffer.isView(value)) return false;
  return (Array.isArray(value) ? value : Object.values(value)).some((v) => namesAny(v, ids, depth + 1));
}

/**
 * MUT-2856 (ADR-841): under the member's own guard, no domain write reaches a profile whose money the person only sees:
 * every one while that profile is the selected one (`selected`), and from any other request one that names it (moving an
 * expense there, filing onto it). The third layer after finishSessionAuth's refusal of every write on that profile.
 */
export function seeOnlyGuard(guard: StoreGuard, seeOnly: { selected: boolean; profileIds: ReadonlySet<string> }): StoreGuard {
  if (!seeOnly.selected && seeOnly.profileIds.size === 0) return guard;
  return {
    ...guard,
    assertArguments(repo, method, args) {
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (typeof access !== 'object' || !('write' in access) || SEE_ONLY_WRITES.has(`${repo}.${method}`)) return;
      if (seeOnly.selected || namesAny(args, seeOnly.profileIds)) throw moneySeeOnly();
    },
  };
}

/**
 * MUT-435: every store method an MCP agent's tools may call, by name — the agent's whole reach into the store. A
 * method's class alone opens nothing (not even `read`); a tool that needs a method adds it here, with a test. Which
 * profile a call may touch is the tool's check (mcp/context.ts `agentProfile`: owned or co-owned, P1), not this list's.
 */
export const AGENT_STORE_METHODS: ReadonlySet<string> = new Set([
  'memberships.find',
  'memberships.listByUser',
  'organizations.getById',
  'expenseCategories.list',
  'customers.list',
  'vendors.search',
  'inboxEntries.list',
  'expenses.list',
  'expenses.vendorChargesBy',
  'vendorAliases.listOf',
  // MUT-436 write tools: add_expense (profile: compose + vendors + audit; inbox: create) and their idempotency claims.
  'idempotency.claim',
  'idempotency.complete',
  'idempotency.fail',
  'userIdempotency.claim',
  'userIdempotency.complete',
  'userIdempotency.fail',
  'expenses.create',
  'expenses.getById',
  'expenseCategories.getById',
  'customers.getById',
  'projects.getById',
  'vendors.resolve',
  'vendors.touch',
  'inboxEntries.create',
  'audit.append',
  // MUT-2236: a grant's write count for the daily cap.
  'audit.countSince',
  // MUT-436 receipt tools (expenses/receipts-compose.ts).
  'expenseReceipts.create',
  'expenseReceipts.setKey',
  'expenseReceipts.getById',
  'expenseReceipts.listByExpense',
  'expenseReceipts.completeOnExpense',
  'expenseReceipts.complete',
  'expenseReceipts.countPendingSince',
  // MUT-437: look-alike checks on every agent expense write, and file_inbox_entry.
  'agentWriteLock.run',
  'inboxEntries.listMatchCandidates',
  'inboxEntries.getById',
  'inboxEntries.fileAsExpense',
  'expenseReceipts.countReadyByExpenseIds',
  'expenseReceipts.papersOnExpenses',
  'expenseReceipts.papersCarrying',
  // MUT-1391: send_for_review and list_reviews: the person's own reviews and what their profiles' books say about the lines.
  'bankStatementReads.createAgentReview',
  'bankStatementReads.listAgentReviews',
  'bankStatementReads.choices',
  'bankStatementReads.priorRowKeys',
  'expenseReceipts.list',
]);

/**
 * MUT-434/435: the guard for an MCP agent (an OAuth access token on /mcp). It fails closed: only the methods named in
 * AGENT_STORE_METHODS pass, whatever their class; an unclassified method still throws.
 */
export function agentStoreGuard(): StoreGuard {
  return {
    assertCanCall(repo, method) {
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (!access) throw new Error(`Unclassified store method ${repo}.${method}`);
      if (!AGENT_STORE_METHODS.has(`${repo}.${method}`)) throw principalNotAccepted();
    },
  };
}

/**
 * MUT-1176: what a paired device's request may touch, by the scope it holds. Listed, never derived: a device runs as its
 * owner, so everything the owner could reach below the routes is closed here unless issuing a document needs it.
 */
export const DEVICE_STORE_METHODS: Readonly<Partial<Record<PartnerScope, ReadonlySet<string>>>> = {
  'issuing:device': new Set<string>([
    'idempotency.claim',
    'idempotency.complete',
    'idempotency.fail',
    'audit.append',
    // The issue itself: the setup it needs, the customer and matter it names, a foreign currency's rate, the letterhead's layout.
    'issuing.issue',
    // MUT-2419: the business's country, which says whose rules the document follows.
    'issuing.rulesFactsOf',
    'taxIdentities.issuingFactsOf',
    'customers.getById',
    'projects.getById',
    'cheques.forPayments',
    'savedItems.touch',
    'businessBrand.get',
    'representativeRates.latestOnOrBefore',
    'representativeRates.putMany',
    // An allocation number, asked for with the owner's connection (a stale token is refreshed under the lock).
    'issuing.counters',
    'issuing.getTaxConnection',
    'issuing.withTaxConnectionLock',
    'issuing.allocationGrant',
    'issuing.issuedByKey',
    'issuing.saveAllocationGrant',
    'issuing.saveAllocationHold',
    // Who pays and what the plan allows (the documents cap, MUT-735).
    'features.activeFor',
    'memberships.listByUser',
    'organizations.getById',
    'integrations.findByOrganizationAndProvider',
    'billing.factsFor',
    'billing.paidHardCaps',
    'billing.overCapGiftOf',
    'billing.hasLivePilot',
    'billing.pilotDocumentsAllowanceOf',
    'planLimits.rows',
    // The document read back, with its state (issuing/derive-states.ts).
    'issuing.getById',
    'issuing.list',
    'issuing.paymentRequestFacts',
    'issuing.copiesOf',
    'issuing.quoteRows',
    'issuing.fromQuoteOf',
    'issuing.quoteRoundsOf',
    'issuing.cancellationsOf',
    'issuing.noteMarksOf',
    'receivables.getByIds',
    // MUT-1274: the day close and its X, from the counter.
    'dayCloses.draft',
    'dayCloses.close',
    'dayCloses.getById',
  ]),
};
/** GET /v1/issuing-device/me, whatever the scopes. */
const DEVICE_SELF_READS: ReadonlySet<string> = new Set(['issuing.getIssuer', 'issuing.getSetup']);

export function deviceStoreGuard(scopes: readonly PartnerScope[]): StoreGuard {
  return {
    assertCanCall(repo, method) {
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (!access) throw new Error(`Unclassified store method ${repo}.${method}`);
      const name = `${repo}.${method}`;
      if (!DEVICE_SELF_READS.has(name) && !scopes.some((s) => DEVICE_STORE_METHODS[s]?.has(name))) throw principalNotAccepted();
    },
  };
}

/**
 * MUT-560 (ADR-247), renamed by MUT-575 (ADR-249): the `sessionOnly` methods a read-only viewer of one profile may
 * call, for that profile's entries feed. The feed is classed `sessionOnly` (it reads across a person's memberships); a
 * share link's view routes and an accountant's `/v1/profile-entries` read it for their one profile, and it never
 * writes (MUT-270 D2). One named list for both guards, never derived: a method joins only by being listed here.
 */
export const PROFILE_FEED_READS: ReadonlySet<string> = new Set(['entries.list', 'entries.settledOwedIds']);

/**
 * MUT-559 (ADR-245, D2): the guard for an accountant's request on a profile shared with them, the third refusal layer
 * after the method gate and the derived GET allowlist (auth/middleware.ts). Only reads pass (and PROFILE_FEED_READS,
 * MUT-575), whatever their class says a session may otherwise do; every other method answers READ_ONLY_PROFILE
 * (ACCOUNTANT_READ_ONLY). The last-viewed stamp and SYSTEM catch-up posting run on the store beneath the guard
 * (`unguarded`), as for every session.
 */
/**
 * MUT-568 (ADR-260): an accountant reads a shared profile's issued documents when its owner holds `invoicing`, so the
 * issuing routes read the owner's flags under the accountant's guard. A read of flags only; listed, never derived.
 * MUT-736 (ADR-282): the Tax Authority status and the invoicing setup read whether the payer's plan includes the
 * connection (`taxAuthorityPlanOf`), so the owner's billing facts are read too; only allowed/next plan is answered.
 */
/**
 * MUT-1646: `vatPeriods.viewsOf` is sessionOnly (an owner's or the accountant's own session reads it across profiles),
 * but GET /v1/expenses/vat-period reads it for the one shared profile only, so an accountant with a grant sees the VAT
 * period preset on the client's Bills and Needs receipt. A read; every vatPeriods write stays refused.
 */
export const ACCOUNTANT_EXTRA_READS: ReadonlySet<string> = new Set([...PROFILE_FEED_READS, 'features.activeFor', 'billing.factsFor', 'billing.pilotDocumentsAllowanceOf', 'billing.ownedBusinessesOf', 'vatPeriods.viewsOf']);

/**
 * MUT-1651 (ADR-258, D10): reads that return expense ROWS with no receipt behind them. An accountant never gets them:
 * the desk sees only totals per currency and category (`withoutReceiptSummaries`) and a count (`needsReceiptTotals`).
 */
export const ACCOUNTANT_REFUSED_READS: ReadonlySet<string> = new Set(['expenses.withoutReceiptItems']);

/**
 * MUT-1599 (epic MUT-1586, Q1 recommended A): the only writes every accountant with a grant makes, read or write: their
 * own internal notes on the client's issued documents. Each store method writes its own audit row, so no `control`
 * method opens with them. Listed, never derived; the route keeps edits and deletes to the author.
 */
export const ACCOUNTANT_NOTE_WRITES: ReadonlySet<string> = new Set(['documentNotes.add', 'documentNotes.edit', 'documentNotes.remove', 'documentNotes.restore']);

export function accountantStoreGuard(write: OfficeWrite | null = null): StoreGuard {
  const base = readOnlyStoreGuard(ACCOUNTANT_EXTRA_READS, accountantReadOnly);
  if (write) {
    const office = officeWriteGuard(base, write);
    return { ...office, assertCanCall: (repo, method) => (ACCOUNTANT_NOTE_WRITES.has(`${repo}.${method}`) ? undefined : office.assertCanCall(repo, method)) };
  }
  return {
    ...base,
    assertCanCall(repo, method) {
      if (ACCOUNTANT_NOTE_WRITES.has(`${repo}.${method}`)) return;
      if (ACCOUNTANT_REFUSED_READS.has(`${repo}.${method}`)) throw accountantReadOnly();
      base.assertCanCall(repo, method);
    },
    narrow: accountantExpenseView,
  };
}

/**
 * MUT-1725 (ADR-512 d5): what a writing office's request needs below the routes: the client's writer of record (so a
 * Malafat-fed client keeps its own), the client, the office and the person (the writer of record), and the grant.
 */
export interface OfficeWrite {
  profileWriter: ProfileWriter;
  clientId: string;
  officeId: string | null;
  userId: string;
  grantId: string;
}

/**
 * MUT-1725: store writes a writing office never makes although their domain is the office's: moving an expense or a
 * receipt to another profile (the person's own profiles, never the client's).
 */
export const OFFICE_REFUSED_WRITES: ReadonlySet<string> = new Set(['expenses.moveToProfile', 'expenseReceipts.moveToProfile']);

/** MUT-1725 (ADR-512 decision #8): the office closes and reopens a client's month; month-close.ts `closer` checks the rest. */
export const OFFICE_EXTRA_WRITES: ReadonlySet<string> = new Set(['organizations.closeMonth', 'organizations.reopenMonth']);

type OfficeAction = 'recorded' | 'amended' | 'deleted';
interface OfficeEntryWriteSpec {
  type: OfficeEntryType;
  area: OfficeArea;
  action: OfficeAction;
  /** The entity the call wrote, from its arguments and result; null when it wrote nothing (stale, not found). */
  entity(args: readonly unknown[], result: unknown): string | null;
}

/** The area an office entry is in, as `accountant_entry_recorded|amended {area}` and the audit rows name it. */
export type OfficeArea = 'expenses' | 'receipts' | 'income' | 'owed' | 'customers';

const idOf = (value: unknown): string | null => (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? (value as { id: string }).id : null);
const created = (_args: readonly unknown[], result: unknown) => idOf(result);
const updated = (args: readonly unknown[], result: unknown) => ((result as { kind?: string } | null)?.kind === 'updated' ? (args[1] as string) : null);
const removed = (args: readonly unknown[], result: unknown) => (result ? (args[1] as string) : null);

/**
 * MUT-1725 (ADR-512 d5): the store writes that make or change a client's entry, and what each one is. After one of these
 * resolves under a writing office, the guard notes the writer of record (`officeEntries.note`) and appends an
 * `accountant.recorded|amended|deleted` audit row on the client's profile with the office id. Writes not listed here
 * (vendors, categories, idempotency) pass the guard but are not entries.
 */
export const OFFICE_ENTRY_WRITES: Readonly<Record<string, OfficeEntryWriteSpec>> = {
  'expenses.create': { type: 'expense', area: 'expenses', action: 'recorded', entity: created },
  'expenses.update': { type: 'expense', area: 'expenses', action: 'amended', entity: updated },
  'expenses.setPaidWith': { type: 'expense', area: 'expenses', action: 'amended', entity: updated },
  'expenses.softDelete': { type: 'expense', area: 'expenses', action: 'deleted', entity: removed },
  'expenseReceipts.create': { type: 'receipt', area: 'receipts', action: 'recorded', entity: created },
  'expenseReceipts.softDelete': { type: 'receipt', area: 'receipts', action: 'deleted', entity: removed },
  'payments.capture': { type: 'payment', area: 'income', action: 'recorded', entity: (_a, r) => idOf((r as { payment?: unknown } | null)?.payment) },
  'payments.redateCapture': { type: 'payment', area: 'income', action: 'amended', entity: updated },
  'payments.setPaymentAccount': { type: 'payment', area: 'income', action: 'amended', entity: updated },
  'payments.undoCapture': { type: 'payment', area: 'income', action: 'deleted', entity: (a, r) => ((r as { payment?: unknown } | null)?.payment ? (a[1] as string) : null) },
  'receivables.createAdjustment': { type: 'receivable', area: 'owed', action: 'recorded', entity: created },
  'receivables.redateAdjustment': { type: 'receivable', area: 'owed', action: 'amended', entity: updated },
  'receivables.softDeleteAdjustment': { type: 'receivable', area: 'owed', action: 'deleted', entity: removed },
  'customers.create': { type: 'customer', area: 'customers', action: 'recorded', entity: created },
  'customers.update': { type: 'customer', area: 'customers', action: 'amended', entity: updated },
  'customers.archive': { type: 'customer', area: 'customers', action: 'deleted', entity: removed },
};

function officeWriteGuard(reads: StoreGuard, write: OfficeWrite): StoreGuard {
  return {
    assertCanCall(repo, method) {
      const key = `${repo}.${method}`;
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (!access) throw new Error(`Unclassified store method ${key}`);
      if (access === 'control' || OFFICE_EXTRA_WRITES.has(key)) return;
      if (typeof access === 'object' && 'write' in access) {
        if (!OFFICE_REFUSED_WRITES.has(key) && officeMayWrite(access.write, write.profileWriter)) return;
        throw accountantReadOnly();
      }
      // Reads as for any accountant, but every expense (ADR-258's narrow lifts for a writing grant, Basel 2026-12-11).
      reads.assertCanCall(repo, method);
    },
    async after(base, repo, method, args, result) {
      const spec = OFFICE_ENTRY_WRITES[`${repo}.${method}`];
      const entityId = spec?.entity(args, result);
      if (!spec || !entityId) return;
      const at = tryGetContext<AppEnv>()?.var.now?.() ?? new Date();
      if (spec.action !== 'deleted') await base.officeEntries.note({ organizationId: write.clientId, entityType: spec.type, entityId, officeOrganizationId: write.officeId, userId: write.userId, action: spec.action, at });
      await base.audit.append({
        organizationId: write.clientId,
        actorType: 'USER',
        actorId: write.userId,
        action: `accountant.${spec.action}`,
        entityType: spec.type,
        entityId,
        requestId: tryGetContext<AppEnv>()?.var.requestId ?? null,
        metadata: { area: spec.area, officeId: write.officeId, grantId: write.grantId },
      } as AuditEventInput);
    },
  };
}

/**
 * MUT-560 (ADR-247): the guard every share-link view request runs under, so even a mistaken write in a view handler
 * throws 403 READ_ONLY_PROFILE (SHARE_LINK_READ_ONLY). Reads pass, and PROFILE_FEED_READS; nothing else. The
 * link's own lookups and "last viewed" stamps run on the base store the routes are handed, as authenticate() does.
 */
export function shareLinkStoreGuard(): StoreGuard {
  return readOnlyStoreGuard(SHARE_LINK_EXTRA_READS, shareLinkReadOnly);
}

/** MUT-660 (ADR-270): a link's summary and download split income when the owner holds `invoicing`, so they read the owner's flags. A read of flags only. */
export const SHARE_LINK_EXTRA_READS: ReadonlySet<string> = new Set([...PROFILE_FEED_READS, 'features.activeFor']);

/**
 * MUT-314 (ADR-248): the guard a period download's stream runs under, whoever asked, so nothing it reaches can write.
 * A share link's stream keeps the link's own guard; an owner's or an accountant's reads like an accountant's, plus the
 * entries feed (sessionOnly: it reads across a person's profiles; the download reads it for its one profile). MUT-1323: the
 * detailed VAT report also reads the profile's VAT period view (`vatPeriods.viewsOf`, a read).
 */
export const PERIOD_DOWNLOAD_SESSION_READS: ReadonlySet<string> = new Set(['entries.list', 'features.activeFor', 'vatPeriods.viewsOf']);

export function periodDownloadStoreGuard(kind: 'member' | 'accountant' | 'link'): StoreGuard {
  if (kind === 'link') return shareLinkStoreGuard();
  const guard = readOnlyStoreGuard(PERIOD_DOWNLOAD_SESSION_READS, accountantReadOnly);
  // An accountant's download holds what they see: only the expenses with a receipt (accountantExpenseView).
  return kind === 'accountant' ? { ...guard, narrow: accountantExpenseView } : guard;
}

function readOnlyStoreGuard(alsoReads: ReadonlySet<string>, refusal: () => ApiError): StoreGuard {
  return {
    assertCanCall(repo, method) {
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess> | undefined>)[repo]?.[method];
      if (!access) throw new Error(`Unclassified store method ${repo}.${method}`);
      if (access === 'read' || (typeof access === 'object' && 'read' in access) || alsoReads.has(`${repo}.${method}`)) return;
      throw refusal();
    },
  };
}

const BASES = new WeakMap<LedgerStore, LedgerStore>();

/**
 * The store every route factory receives. Each repository call consults the
 * guard authenticate() set on the current request (Hono context storage);
 * outside a request, or on a request with no guard (/admin, health, the
 * public sign-in), calls pass straight through. Helpers that are handed the
 * store are covered too, because the check lives in the store, not the handler.
 */
export function requestScopedStore(base: LedgerStore): LedgerStore {
  const repositories = new Map<string, unknown>();
  const scoped = new Proxy(base, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof prop !== 'string' || !(prop in STORE_ACCESS)) {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      if (!repositories.has(prop)) repositories.set(prop, guardRepository(prop, value as Record<string, unknown>, base));
      return repositories.get(prop);
    },
  });
  BASES.set(scoped, base);
  return scoped;
}

/**
 * The one escape hatch: the store beneath the guard. Used only for lazy
 * posting by a session (ADR-037 decision 8), through `lazyPostingOf`; a test
 * pins its call sites.
 */
export function unguarded(store: LedgerStore): LedgerStore {
  return BASES.get(store) ?? store;
}

function guardRepository(name: string, repository: Record<string, unknown>, base?: LedgerStore): Record<string, unknown> {
  return new Proxy(repository, {
    get(target, method) {
      const value: unknown = Reflect.get(target, method, target);
      if (typeof method !== 'string' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const vars = tryGetContext<AppEnv>()?.var;
        try {
          vars?.storeGuard?.assertCanCall(name, method);
          vars?.storeGuard?.assertArguments?.(name, method, args);
        } catch (err) {
          return Promise.reject(err);
        }
        const narrow = vars?.storeGuard?.narrow;
        if (narrow) args = narrow(name, method, args);
        // MUT-593/598: a delegated call, on /v1 (identity) or Malafat's connector on /mcp (agent).
        const delegatedUser = vars?.identity?.via ? vars.identity.user : vars?.agent?.via ? vars.agent.user : null;
        if (delegatedUser) stampDelegatedAudit(args, delegatedUser.id);
        const result = (value as (...a: unknown[]) => unknown).apply(target, args);
        // MUT-1725: the writing office's writer of record and audit, after the write and before the caller sees it.
        const after = vars?.storeGuard?.after;
        if (!after || !base) return result;
        return Promise.resolve(result).then(async (resolved) => {
          await after(base, name, method, args, resolved);
          return resolved;
        });
      };
    },
  });
}

/** How deep stampDelegatedAudit looks for audit rows in a store call's arguments (`input.agentGrants.audit` is 3). */
const AUDIT_SEARCH_DEPTH = 3;

/**
 * MUT-593 (ADR-254 AC9): every audit row a delegated request writes as the person is marked `via: malafat`, here
 * where every write passes, so no route has to remember it. A row reaches the store either as `audit.append`'s
 * argument or inside a transactional write's input (`audit: [...]`, sometimes one level deeper). Rows credited to
 * anyone else (SYSTEM catch-up, ADMIN) are left as they are.
 */
function stampDelegatedAudit(args: readonly unknown[], userId: string): void {
  const visit = (value: unknown, depth: number): void => {
    if (depth > AUDIT_SEARCH_DEPTH || value === null || typeof value !== 'object' || value instanceof Date || ArrayBuffer.isView(value)) return;
    if (Array.isArray(value)) return value.forEach((item) => visit(item, depth + 1));
    const row = value as Partial<AuditEventInput>;
    if (typeof row.action === 'string' && typeof row.entityType === 'string' && 'actorType' in row) {
      if (row.actorType === 'USER' && row.actorId === userId) row.metadata = { ...(row.metadata ?? {}), via: DELEGATED_AUDIT_VIA };
      return;
    }
    for (const nested of Object.values(value)) visit(nested, depth + 1);
  };
  for (const arg of args) visit(arg, 0);
}
