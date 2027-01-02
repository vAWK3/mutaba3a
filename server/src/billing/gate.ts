import { ApiError } from '../errors.js';
import { wireSource, type Entitlement, type EntitlementState } from './entitlement.js';

/**
 * MUT-361 (ADR-181, amending ADR-160 decision 4): the lapse gate, decided at the door. `authenticate()` applies it
 * once per session request, for a cookie session and a phone device session alike; an API key (Malafat) is never
 * gated. Pure: the middleware gathers the entitlements (coverage.ts), this decides.
 *
 *   request                                 rule
 *   ─────────────────────────────────────── ──────────────────────────────────────────────────────────────
 *   profile-scoped (X-Mutaba3a-Profile)     that profile's state: open → anything; read-only → safe methods;
 *                                           locked → only LOCKED_OPEN_ENDPOINTS (the records export)
 *   organization-independent, 'open'        never gated (identity, sessions, billing, fx, leaving a profile)
 *   organization-independent, 'person'      the person's standing: the best state across their profiles
 *   organization-independent, 'pathProfile' the state of the profile named in the path (members only)
 *   organization-independent, 'client'      the client's business named in the path: its members, and its accountants
 *   organization-independent, 'office'      the accountant's office, on whose books it is written; with none, 'person'
 *   organization-independent, 'desk'        the same for what an accountant keeps of their own: their own office first
 *   organization-independent, 'route'       the business is in the record or the body, so the route asks for it
 *                                           (auth/billing-gate.ts gateBusinessWrite), after its own access check
 *   a write missing here (MUT-2869)         every business it could touch must be open; a read missing here: 'person'
 *
 * Nothing here deletes or hides a record: a refused request changes nothing, and the export always works.
 */

/** What a person may do on a profile, or across all of theirs. */
export type Standing = 'open' | 'read-only' | 'locked';
export type GateClass = 'open' | 'person' | 'pathProfile' | 'client' | 'office' | 'desk' | 'route';
/** Several: each must allow it. */
export type GateRule = GateClass | readonly GateClass[];

const each = (rule: GateRule, endpoints: readonly string[]): Record<string, GateRule> => Object.fromEntries(endpoints.map((e) => [e, rule]));
const EMPLOYEE = 'payroll/employees/:employeeId';
/** The same payroll on the owner's door and the accountant's. */
const payrollGate = (base: string, rule: GateClass): Record<string, GateRule> => ({
  ...each('person', ['employees', 'employees/:employeeId', 'employees/:employeeId/form-101', 'employees/:employeeId/form-101/invitations', 'employees/:employeeId/form-101/versions/:versionId', 'employees/:employeeId/form-101/versions/:versionId/attachments/:attachmentId/download', 'employees/:employeeId/form-101/versions/:versionId/pdf', 'employees/:employeeId/items/:itemKey/download', 'employees/:employeeId/payslips', 'employees/:employeeId/payslips/:payslipId/download', 'form-101/queue'].map((path) => `GET ${base}/payroll/${path}`)),
  ...each(rule, [
    `POST ${base}/payroll/employees`, `PATCH ${base}/${EMPLOYEE}`, `DELETE ${base}/${EMPLOYEE}`,
    `POST ${base}/${EMPLOYEE}/form-101/invitations`, `POST ${base}/${EMPLOYEE}/form-101/versions/:versionId/accept`, `POST ${base}/${EMPLOYEE}/form-101/versions/:versionId/reject`, `POST ${base}/${EMPLOYEE}/form-101/versions/:versionId/signed`,
    `PATCH ${base}/${EMPLOYEE}/items/:itemKey`, `POST ${base}/${EMPLOYEE}/items/:itemKey/uploads`, `POST ${base}/${EMPLOYEE}/items/:itemKey/uploads/:fileId/complete`,
    `POST ${base}/${EMPLOYEE}/payslips`, `DELETE ${base}/${EMPLOYEE}/payslips/:payslipId`, `POST ${base}/${EMPLOYEE}/payslips/:payslipId/complete`, `PUT ${base}/${EMPLOYEE}/payslips/:payslipId/expense`, `POST ${base}/${EMPLOYEE}/payslips/:payslipId/read`,
    `POST ${base}/${EMPLOYEE}/upload-link`,
  ]),
  // Ending a link somebody outside holds is privacy, as with share links.
  ...each('open', [`DELETE ${base}/${EMPLOYEE}/form-101/invitations`, `DELETE ${base}/${EMPLOYEE}/upload-link`]),
});

/**
 * The only profile-scoped endpoints a LOCKED profile still answers: MUT-325's records export and its receipts, and
 * MUT-314's period download (D14: a lapse never blocks a download; its stream is public, outside the gate).
 */
export const LOCKED_OPEN_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/records-export', 'GET /v1/records-export/receipts/:receiptId', 'GET /v1/records-export/conversation-files/:fileId', 'GET /v1/period-downloads/ticket', 'POST /v1/receipts/zip-ticket', 'POST /v1/period-downloads/documents-job', 'GET /v1/period-downloads/documents-job']);

/**
 * Every organization-independent session endpoint, classified. A test walks the set the server itself uses
 * (app.ts SESSION_ORGANIZATION_INDEPENDENT_ROUTES) and its route table, and fails on any endpoint missing here
 * (MUT-2869), so a new person-level route can't slip past the gate unclassified.
 */
export const PERSON_LEVEL_GATE: Readonly<Record<string, GateRule>> = {
  // The identity row and the session: who the person is, signing out, their own preferences and the terms.
  'GET /v1/me': 'open',
  'POST /v1/me/barmajiyat-link': 'open',
  'PATCH /v1/me/malafat-suggestions': 'open',
  'PATCH /v1/me/trial-prompt': 'open',
  'PATCH /v1/me/locale': 'open',
  'PATCH /v1/me/books-check-window': 'open',
  'POST /v1/me/terms-acceptance': 'open',
  // MUT-787: the signup choice is a preference on the person (like the trial prompt), open while locked.
  'POST /v1/me/signup-choice': 'open',
  'POST /v1/me/password': 'open',
  'DELETE /v1/sessions/current': 'open',
  'POST /v1/sessions/current/confirm': 'open',
  'DELETE /v1/device-sessions/current': 'open',
  // MUT-2456 (ADR-750 d7): everything on You is free, so a lapse on a business never closes a person's goals.
  'GET /v1/savings-goals': 'open',
  'POST /v1/savings-goals': 'open',
  'GET /v1/savings-goals/:goalId': 'open',
  'PATCH /v1/savings-goals/:goalId': 'open',
  'DELETE /v1/savings-goals/:goalId': 'open',
  'POST /v1/savings-goals/:goalId/entries': 'open',
  'DELETE /v1/savings-goals/:goalId/entries/:entryId': 'open',
  'POST /v1/savings-goals/:goalId/bought': 'open',
  'DELETE /v1/savings-goals/:goalId/bought': 'open',
  // Paying is how a lapse ends.
  'GET /v1/billing': 'open',
  'POST /v1/billing/checkout-session': 'open',
  'POST /v1/billing/portal-session': 'open',
  // MUT-533 (D5): paying a past-due invoice is how GRACE ends.
  'POST /v1/billing/card-retry': 'open',
  // MUT-531: changing one's own plan moves money, never a record.
  'GET /v1/billing/yearly-switch': 'open',
  'POST /v1/billing/yearly-switch': 'open',
  // MUT-532: pausing, cancelling and the stay offer are how a person handles their plan, paused or not.
  'GET /v1/billing/retention': 'open',
  'POST /v1/billing/pause': 'open',
  'DELETE /v1/billing/pause': 'open',
  'POST /v1/billing/cancellation': 'open',
  'DELETE /v1/billing/cancellation': 'open',
  'POST /v1/billing/stay-offer': 'open',
  // MUT-734: changing plan moves money, never a record (and moving up is how a capped person writes again).
  'POST /v1/billing/plan-change/preview': 'open',
  'POST /v1/billing/plan-change': 'open',
  'DELETE /v1/billing/plan-change': 'open',
  // MUT-733: taking the over-cap gift is how a capped payer writes again this month.
  'POST /v1/billing/over-cap-gift': 'open',
  // MUT-752: closing the pilot Welcome is the person's own onboarding.
  'POST /v1/billing/pilot-welcome': 'open',
  // MUT-777 (ADR-333): the tester's yes to watched sessions is theirs to give whatever their standing.
  'POST /v1/billing/pilot-watch-consent': 'open',
  // MUT-1215 (ADR-440): a client reports the first sight of the grace's end, whatever the person's standing now.
  'POST /v1/billing/pilot-dropped-seen': 'open',
  // MUT-731 (ADR-284): choosing Starter or the active business is how a read-only person writes again; the trial step
  // shown is the person's own onboarding.
  'POST /v1/billing/starter': 'open',
  'PUT /v1/billing/active-businesses': 'open',
  'POST /v1/billing/solo-trial/offered': 'open',
  // MUT-950: the person's own "seen" cursor for plan-limit notices.
  'POST /v1/billing/plan-limits-seen': 'open',
  // Reference rates: no record of anyone's.
  'GET /v1/fx-rates': 'open',
  // MUT-115: a person's own passkeys are identity, like the password (the sign-in routes are public, never gated).
  'GET /v1/passkeys': 'open',
  'POST /v1/passkeys/creation-options': 'open',
  'POST /v1/passkeys': 'open',
  'PATCH /v1/passkeys/:passkeyId': 'open',
  'DELETE /v1/passkeys/:passkeyId': 'open',
  // MUT-370: the person's answer to the passkey suggestion, identity like the trial prompt.
  'PATCH /v1/me/passkey-prompt': 'open',
  // MUT-710: two-step sign-in is identity, like the password and passkeys: a read-only or locked person can still turn
  // it on, change it and get new recovery codes (it writes no record).
  'GET /v1/me/two-factor': 'open',
  'POST /v1/me/two-factor/challenge': 'open',
  'POST /v1/me/two-factor/enrolment': 'open',
  'POST /v1/me/two-factor/enrolment/confirm': 'open',
  'POST /v1/me/two-factor/recovery-codes': 'open',
  'DELETE /v1/me/two-factor': 'open',
  // MUT-459 (D2): the operator console is the operator's role, not a paid feature: a lapse on their own account never
  // locks them out of approving anyone else.
  'GET /v1/operator/signup-reviews': 'open',
  'POST /v1/operator/signup-reviews/:userId/approve': 'open',
  'POST /v1/operator/signup-reviews/:userId/decline': 'open',
  'POST /v1/operator/signup-reviews/:userId/resend': 'open',
  'POST /v1/operator/step-up/options': 'open',
  'POST /v1/operator/step-up': 'open',
  // MUT-461: the accounts the operator acts on, the same rule.
  'GET /v1/operator/accounts': 'open',
  'GET /v1/operator/accounts/:userId': 'open',
  'POST /v1/operator/accounts/:userId/disable': 'open',
  'POST /v1/operator/accounts/:userId/enable': 'open',
  'POST /v1/operator/accounts/:userId/sessions/revoke': 'open',
  'POST /v1/operator/accounts/:userId/setup-link': 'open',
  // MUT-462: grants, flags and firm requests, the same rule.
  'GET /v1/operator/accounts/:userId/billing-grants': 'open',
  'POST /v1/operator/accounts/:userId/billing-grants': 'open',
  'DELETE /v1/operator/accounts/:userId/billing-grants/:grantId': 'open',
  'PUT /v1/operator/accounts/:userId/features/:feature/state': 'open',
  // MUT-593: the per-firm Malafat switch.
  'POST /v1/operator/organizations/:organizationId/malafat-delegation': 'open',
  // MUT-1899: the per-profile "MTB3A owns the money" switch.
  'POST /v1/operator/organizations/:organizationId/money-owner': 'open',
  // MUT-2496: the paper copies in Makhzan.
  'POST /v1/operator/organizations/:organizationId/paper-copies': 'open',
  'GET /v1/operator/paper-copies': 'open',
  // MUT-1881: the same two switches for any partner app.
  'PUT /v1/operator/organizations/:organizationId/integrations/:provider': 'open',
  'DELETE /v1/operator/organizations/:organizationId/integrations/:provider': 'open',
  'POST /v1/operator/organizations/:organizationId/integrations/:provider/delegation': 'open',
  // MUT-764: approving an accountant to create customers, the same rule.
  'GET /v1/operator/accounts/:userId/accountant-provisioning': 'open',
  'PUT /v1/operator/accounts/:userId/accountant-provisioning': 'open',
  'DELETE /v1/operator/accounts/:userId/accountant-provisioning': 'open',
  'GET /v1/operator/provisioned-accounts': 'open',
  // MUT-735 (ADR-281): Operator › Usage, the same rule.
  'GET /v1/operator/usage/overview': 'open',
  // MUT-1108: Operator › Pilot ending, a read behind the operator gate.
  'GET /v1/operator/pilot-ending': 'open',
  // MUT-1953: Operator > Allocation orphans, a read behind the operator gate.
  'GET /v1/operator/allocation-orphans': 'open',
  // MUT-1233: Operator › Product news (draft, approve, send): the operator is never gated by a plan.
  'GET /v1/operator/mail': 'open',
  'GET /v1/operator/product-news': 'open',
  'PUT /v1/operator/product-news/:month': 'open',
  'POST /v1/operator/product-news/:month/approve': 'open',
  'POST /v1/operator/product-news/:month/send': 'open',
  'GET /v1/operator/usage/people': 'open',
  'GET /v1/operator/accounts/:userId/usage': 'open',
  'GET /v1/operator/usage/routes': 'open',
  'GET /v1/operator/usage/export.csv': 'open',
  // MUT-1112 (ADR-386): Operator › Consents, the same rule.
  'GET /v1/operator/consents': 'open',
  // MUT-1112: a consent is the person's own answer, never a paid feature: a lapsed person can always read and change it.
  'GET /v1/me/consents': 'open',
  'PUT /v1/me/consents/:consentId': 'open',
  // MUT-559 (ADR-245): who can read a profile is privacy, never a paid feature: an owner sees and revokes their
  // accountants, and an accountant accepts or leaves, in any state. Inviting is a write on the profile in the path.
  'GET /v1/profiles/:profileId/accountants': 'open',
  'DELETE /v1/profiles/:profileId/accountants/:grantId': 'open',
  'POST /v1/profiles/:profileId/accountants': 'pathProfile',
  // MUT-1725: the owner's write switch. Switching off is always allowed, like revoking (Basel, 2026-12-12), so the gate is open;
  // switching on is refused by the route itself on a read-only or locked profile (routes/accountants.ts).
  'PUT /v1/profiles/:profileId/accountants/:grantId/write': 'open',
  'POST /v1/accountant-invites/accept': 'open',
  // MUT-1098 (ADR-387): who owns a profile is never a paid feature: cancelling frees a seat, and accepting needs no plan
  // of the partner's (AC5). Inviting is a write on the profile in the path, gated by its state like accountants'.
  'POST /v1/profiles/:profileId/owner-invites': 'pathProfile',
  'DELETE /v1/profiles/:profileId/owner-invites/:inviteId': 'open',
  'POST /v1/owner-invites/accept': 'open',
  // MUT-834: handing a profile over is never a paid feature either; a lapsed profile can pass to a partner who pays. The
  // receiver's caps are checked at accept (PROFILE_LIMIT, PLAN_LIMIT).
  'POST /v1/profiles/:profileId/handover': 'open',
  'DELETE /v1/profiles/:profileId/handover': 'open',
  'POST /v1/owner-invites/:inviteId/accept-handover': 'open',
  'POST /v1/owner-invites/:inviteId/decline-handover': 'open',
  'DELETE /v1/clients/:profileId': 'open',
  // MUT-762 (desk v2): a phone number is the person's own; billing never gates it.
  'PATCH /v1/clients/:profileId': 'open',
  'PUT /v1/me/phone': 'open',
  // MUT-2121: where logging starts and hiding Personal are the person's own preferences; billing never gates them.
  'PATCH /v1/me': 'open',
  // MUT-1151: dismissing a security alert is never held back by billing.
  'POST /v1/me/security-alerts/seen': 'open',
  // MUT-764 (accountant channel): the accountant never pays, so creating a customer's account is never gated by their own billing; the customer's plan is theirs.
  'POST /v1/accountant/customers': 'open',
  // MUT-765: the same rule for the list and the setup actions.
  'GET /v1/accountant/customers': 'open',
  'POST /v1/accountant/customers/:userId/link': 'open',
  'PUT /v1/accountant/customers/:userId/email': 'open',
  // MUT-2375: what the customer said about marketing email is a consent, never a paid feature (as PUT /v1/me/consents).
  'PUT /v1/accountant/customers/:userId/marketing-email': 'open',
  // MUT-1352: changing the trial they gave is the accountant's act, never gated by their own billing.
  'PUT /v1/accountant/customers/:userId/trial': 'open',
  // MUT-766: the accountant never pays; the Checkout is the customer's own plan.
  'POST /v1/accountant/customers/:userId/checkout-session': 'open',
  // MUT-575: the client books list reads only who shared what with the person; reading a client is gated per profile.
  'GET /v1/clients': 'open',
  // MUT-1837: the desk's search over the same client books, open as the list is.
  'GET /v1/clients/documents': 'open',
  // MUT-2546: the same search with its clients, in a body; and a person's search over their own businesses, which leaves the
  // LOCKED ones out itself (search/access.ts).
  'POST /v1/clients/search': 'open',
  'POST /v1/me/search': 'open',
  // MUT-2542: what waits across those same client books, open as the list is.
  'GET /v1/clients/waiting': 'open',
  // MUT-560 (ADR-247): seeing and revoking who can read a profile is privacy, never paid; making a link is a write on
  // the profile in the path. The visitor's routes are public: no gate sees them, so a lapsed owner's links keep working.
  'GET /v1/profiles/:profileId/share-links': 'open',
  'DELETE /v1/profiles/:profileId/share-links/:linkId': 'open',
  'POST /v1/profiles/:profileId/share-links': 'pathProfile',
  // MUT-333: a locked or read-only person can always close their account, and keep it.
  'POST /v1/me/closure': 'open',
  'DELETE /v1/me/closure': 'open',
  // MUT-434: connecting or disconnecting an agent is identity, like passkeys: it writes no record. What the agent
  // writes is gated per profile at the tool (agentWriteGate, MUT-436); a lapsed person can always disconnect one.
  'GET /v1/oauth/requests/:requestId': 'open',
  'POST /v1/oauth/requests/:requestId/decision': 'open',
  'GET /v1/oauth/grants': 'open',
  'DELETE /v1/oauth/grants/:grantId': 'open',
  // MUT-1158: the person's own switch for connecting an AI writes no record; a lapsed person can always turn it off.
  'PUT /v1/me/agent-access': 'open',
  // MUT-593: seeing and revoking Malafat's access writes no record; a lapsed person can always revoke it.
  'GET /v1/me/connected-apps': 'open',
  'DELETE /v1/me/connected-apps/:grantId': 'open',
  // MUT-2620: reading which apps are connected to your businesses writes nothing.
  'GET /v1/me/business-apps': 'open',
  // D6: leaving a co-owned profile, or its creator removing someone, adds no record.
  'DELETE /v1/profiles/:profileId/owners/:userId': 'open',
  // D4: the person's own captures and their cross-profile feed, and a new profile of their own.
  'GET /v1/inbox': 'person',
  'GET /v1/inbox/count': 'person',
  'POST /v1/inbox': 'person',
  'PATCH /v1/inbox/:entryId': 'person',
  'DELETE /v1/inbox/:entryId': 'person',
  'GET /v1/entries': 'person',
  // MUT-447: the Reports verdict reads across the person's profiles and leaves LOCKED ones out (personEntitlements).
  'GET /v1/summaries/verdict': 'person',
  'POST /v1/profiles': 'person',
  // MUT-2420: confirming the billing details is the way out of read-only, so no state holds it back.
  'GET /v1/profiles/:profileId/billing-details': 'open',
  'PUT /v1/profiles/:profileId/billing-details': 'open',
  // A profile's own settings follow that profile.
  'PATCH /v1/profiles/:profileId': 'pathProfile',
  'GET /v1/profiles/:profileId/type-change': 'pathProfile',

  // ---- MUT-2869: the routes this table had missed ----
  // Reads keep the person's standing: read-only reads everything.
  ...each('person', [
    'GET /v1/inquiries', 'GET /v1/operations/:idempotencyKey', 'GET /v1/receipt-email', 'GET /v1/receipt-email/arrivals', 'GET /v1/year-outlook',
    'GET /v1/threads', 'GET /v1/threads/:id', 'GET /v1/threads/:id/file-sources', 'GET /v1/threads/:id/files/:fileId/download',
    ...['accounting-export/card-map', 'accounting-export/missing', 'books-year', 'devices', 'home', 'period-status', 'tax-identity', 'tax-identity/id-number', 'vat-periods/current'].map((path) => `GET /v1/profiles/:profileId/${path}`),
    ...[
      'allocation-holds', 'document-requests', 'document-requests/:requestId', 'document-requests/:requestId/documents/:documentId/file', 'document-requests/options', 'document-requests/usage', 'fee', 'inquiries',
      'ledger/accounts', 'ledger/books', 'ledger/books/preview', 'ledger/entries', 'ledger/entries/:entryId', 'ledger/held-events', 'ledger/mappings', 'ledger/reports/account-card', 'ledger/reports/balance-sheet',
      'ledger/reports/profit-and-loss', 'ledger/reports/trial-balance', 'ledger/years', 'next-number', 'payroll/hours', 'tax-identity', 'tax-identity/id-number', 'threads', 'threads/:id/file-sources',
      'threads/:id/files/:fileId/download', 'vat-periods/:periodKey/missing-receipts',
    ].map((path) => `GET /v1/clients/:profileId/${path}`),
    ...[
      'billing', 'document-request-batches', 'document-request-batches/:batchId', 'document-request-lists', 'document-requests', 'message-settings', 'message-templates', 'message-templates/:id', 'message-templates/starters',
      'messages', 'messages/:id', 'numbering', 'payroll/month-status', 'requests', 'threads', 'vat-periods',
    ].map((path) => `GET /v1/clients/${path}`),
    // Reads that are a POST (READ_POSTS).
    'POST /v1/clients/document-request-batches/check', 'POST /v1/clients/messages/preview', 'POST /v1/clients/messages/recipients',
  ]),
  // The bill page: each business, and its packs. Paying, and buying less or more, is never held back.
  ...each('open', ['GET /v1/billing/businesses', 'PUT /v1/billing/businesses/:profileId/packs/:pack', 'DELETE /v1/billing/businesses/:profileId/packs/:pack', 'POST /v1/billing/businesses/:profileId/packs/:pack/preview']),
  // Help from MTB3A.
  ...each('open', ['GET /v1/support/threads', 'GET /v1/support/threads/:id', 'POST /v1/support/public', 'POST /v1/support/threads', 'POST /v1/support/threads/:id/messages', 'POST /v1/support/threads/:id/seen', 'POST /v1/support/threads/:id/calls/:callId/pick']),
  // The person's own notices, mail and reminder choices, and what they have seen or put away: no record of a business.
  ...each('open', [
    'GET /v1/me/notifications', 'POST /v1/me/notifications/:id/read', 'POST /v1/me/notifications/read-all', 'POST /v1/push-devices', 'DELETE /v1/push-devices',
    'GET /v1/me/mail-prefs', 'PUT /v1/me/mail-prefs', 'GET /v1/me/monthly-summary-mail', 'PATCH /v1/me/monthly-summary-mail', 'POST /v1/me/marketing-email-ask',
    'GET /v1/me/reminders', 'PUT /v1/me/reminders', 'GET /v1/me/reminders/daily-checkin', 'PUT /v1/me/reminders/daily-checkin',
    'GET /v1/me/prompts', 'GET /v1/me/prompts/next', 'POST /v1/me/prompts/:key/answer', 'POST /v1/profiles/:profileId/prompts/:key/answer',
    'GET /v1/me/moments/next', 'GET /v1/me/moments/push-plan', 'POST /v1/me/moments/events', 'GET /v1/me/get-started', 'POST /v1/me/get-started/dismiss',
    'PUT /v1/me/receipt-ai', 'POST /v1/me/receipt-ai/offer-dismissed', 'PUT /v1/receipt-email/enabled', 'POST /v1/receipt-email/intro-seen', 'DELETE /v1/receipt-email/gmail-confirmations/:confirmationId',
    'POST /v1/profiles/:profileId/home/dismissals', 'DELETE /v1/profiles/:profileId/home/dismissals/:item',
    'POST /v1/profiles/:profileId/tax-identity/seen', 'POST /v1/profiles/:profileId/tax-identity/later', 'POST /v1/clients/:profileId/tax-identity/seen',
    'POST /v1/threads/:id/seen', 'POST /v1/clients/:profileId/threads/:id/seen',
  ]),
  // Who may reach the person or a business: answering an invitation, muting, blocking and ending access are never paid
  // for (as MUT-559, MUT-1098). Giving access is a write: see 'route' below.
  ...each('open', [
    'GET /v1/me/accountant-messages', 'GET /v1/me/accountant-messages/:id', 'POST /v1/me/accountant-messages/:id/read', 'GET /v1/me/accountant-message-mutes', 'PUT /v1/me/accountant-message-mutes/:accountantUserId',
    'POST /v1/me/accountant-message-blocks/:accountantUserId', 'DELETE /v1/me/accountant-message-blocks/:accountantUserId',
    'GET /v1/me/accountant-requests', 'POST /v1/me/accountant-requests/:id/decline', 'POST /v1/clients/invites/:grantId/accept', 'POST /v1/clients/invites/:grantId/decline',
    'POST /v1/invitations/:invitationId/accept', 'POST /v1/invitations/:invitationId/decline', 'POST /v1/team/invites/:id/accept',
    'DELETE /v1/profiles/:profileId/devices/:deviceId', 'DELETE /v1/receipt-email/senders/:senderId',
    // MUT-764: an accountant never pays to take a client on.
    'POST /v1/clients/requests', 'POST /v1/clients/requests/:id/cancel', 'POST /v1/clients/requests/:id/resend',
  ]),
  // MUT-2456: everything on You is free. One month's answer can write in a business: 'route'.
  ...each('open', ['GET /v1/regular-items', 'POST /v1/regular-items', 'PATCH /v1/regular-items/:itemId', 'DELETE /v1/regular-items/:itemId', 'PUT /v1/regular-items/dismissed']),
  // Partners, the review desk and the operator: a role with MTB3A, no business of the person's (MUT-459 D2).
  ...each('open', [
    'GET /v1/partner', 'POST /v1/partner/terms',
    'GET /v1/reviews', 'GET /v1/reviews/:id', 'GET /v1/reviews/me/profile', 'PUT /v1/reviews/me/profile', 'POST /v1/reviews/:id/decisions', 'DELETE /v1/reviews/:id/decisions/:decisionId', 'POST /v1/reviews/:id/notes', 'POST /v1/reviews/:id/seen',
    ...[
      'GET accounts/:userId/partner', 'POST accounts/:userId/partner-link/rotate', 'PUT accounts/:userId/referral', 'POST accounts/:userId/referral/remove', 'GET acquisition/summary',
      'GET moments', 'GET moments/person', 'PUT moments/:momentId', 'GET partner-terms', 'PUT partner-terms/status', 'GET partners', 'GET partners/:partnerId/referrals', 'GET partners/export.csv',
      'GET reviewers', 'PUT reviewers/:userId', 'DELETE reviewers/:userId', 'GET reviews', 'GET reviews/:id', 'POST reviews', 'POST reviews/:id/close', 'POST reviews/:id/meeting-answer', 'POST reviews/:id/notes', 'POST reviews/:id/send', 'POST reviews/:id/versions',
      'GET support/metrics', 'GET support/name', 'PUT support/name', 'GET support/settings', 'PUT support/settings', 'GET support/saved-replies', 'POST support/saved-replies', 'DELETE support/saved-replies/:id',
      'GET support/threads', 'GET support/threads/:id', 'POST support/calls/:callId/booked', 'POST support/calls/:callId/outcome', 'POST support/threads/:id/assign', 'POST support/threads/:id/calls', 'POST support/threads/:id/draft',
      'POST support/threads/:id/messages', 'POST support/threads/:id/priority', 'POST support/threads/:id/status',
    ].map((route) => route.replace(' ', ' /v1/operator/')),
  ]),
  // A business's own settings and records.
  ...payrollGate('/v1/profiles/:profileId', 'pathProfile'),
  ...each('pathProfile', [
    'PUT /v1/profiles/:profileId/accounting-export/card-map', 'POST /v1/profiles/:profileId/devices', 'POST /v1/profiles/:profileId/home/reminded', 'PUT /v1/profiles/:profileId/reporting-rhythm',
    'PUT /v1/profiles/:profileId/tax-identity', 'POST /v1/profiles/:profileId/tax-identity/remind', 'POST /v1/profiles/:profileId/vat-periods/:periodKey/done',
  ]),
  // What an accountant writes in the client's records follows the client's business, as with X-Mutaba3a-Profile.
  ...payrollGate('/v1/clients/:profileId', 'client'),
  ...each('client', [
    'POST /v1/clients/:profileId/payroll/match-ids', 'POST /v1/clients/:profileId/allocation-holds/:heldKey/decision', 'PUT /v1/clients/:profileId/tax-identity', 'PUT /v1/clients/:profileId/vat-period',
    'POST /v1/clients/:profileId/vat-periods/:periodKey/review',
    ...[
      'POST accounts', 'PATCH accounts/:accountId', 'DELETE accounts/:accountId', 'POST accounts/:accountId/archive', 'POST books', 'POST entries', 'POST entries/:entryId/reversal', 'PUT mappings/:kind/:key', 'POST years/:year/close', 'POST years/:year/reopen',
    ].map((route) => route.replace(' ', ' /v1/clients/:profileId/ledger/')),
  ]),
  // Their door admits people the other client doors don't (whoever the client's alerts reach), so the route asks too.
  ...each(['client', 'route'], ['POST /v1/clients/:profileId/inquiries', 'POST /v1/clients/:profileId/inquiries/:id/close']),
  // The office asks, through its own Makhzan plan: what the client owes does not count (Basel, 2027-01-02).
  ...each('office', [
    'POST /v1/clients/:profileId/document-requests', 'POST /v1/clients/:profileId/signature-requests',
    ...['cancel', 'documents/:documentId/send-back', 'link', 'remind'].map((path) => `POST /v1/clients/:profileId/document-requests/:requestId/${path}`),
  ]),
  // Filing what came is a write in the client's business papers.
  ...each(['office', 'client'], ['add-to-papers', 'documents/:documentId/add-to-papers'].map((path) => `POST /v1/clients/:profileId/document-requests/:requestId/${path}`)),
  // The office's own books, desk and messages: whether the client has paid is not its concern.
  ...each('office', [
    'PUT /v1/accountant-office/members/:userId/scope', 'PUT /v1/clients/:profileId/manager', 'POST /v1/clients/manager-reassign', 'PUT /v1/clients/:profileId/customer-link', 'PUT /v1/clients/:profileId/fee', 'POST /v1/clients/:profileId/charges',
    'PUT /v1/clients/:profileId/record',
    'POST /v1/clients/document-request-lists', 'PATCH /v1/clients/document-request-lists/:listId', 'DELETE /v1/clients/document-request-lists/:listId',
    'POST /v1/clients/:profileId/threads', 'POST /v1/clients/:profileId/threads/:id/messages', 'POST /v1/clients/:profileId/threads/:id/files', 'POST /v1/clients/:profileId/threads/:id/files/:fileId/complete', 'POST /v1/clients/:profileId/threads/:id/files/from-source',
  ]),
  // Kept and sent by the accountant themself, in whichever office.
  ...each('desk', [
    'PUT /v1/clients/numbering', 'PUT /v1/clients/message-settings', 'POST /v1/clients/message-templates', 'PATCH /v1/clients/message-templates/:id', 'POST /v1/clients/message-templates/:id/archive',
    'POST /v1/clients/message-templates/starters/:key/copy', 'POST /v1/clients/messages', 'POST /v1/clients/messages/:id/messages/:messageId/retry', 'POST /v1/clients/messages/test',
  ]),
  // Calling a message off sends nothing.
  ...each('open', ['POST /v1/clients/messages/:id/cancel']),
  // The business is in the record or the body.
  'PUT /v1/accountant-office': ['person', 'route'],
  ...each('office', ['POST /v1/clients/document-request-batches', 'POST /v1/clients/document-request-batches/:batchId/retry']),
  ...each('route', [
    // The business writes to its accountant: open while read-only (gateAnswer).
    'POST /v1/threads', 'POST /v1/threads/:id/messages', 'POST /v1/threads/:id/files', 'POST /v1/threads/:id/files/:fileId/complete', 'POST /v1/threads/:id/files/from-source',
    'POST /v1/receipt-email/senders', 'PATCH /v1/receipt-email/senders/:senderId', 'POST /v1/receipt-email/senders/:senderId/resend',
    'PUT /v1/regular-items/:itemId/months/:month', 'DELETE /v1/regular-items/:itemId/months/:month',
    'POST /v1/me/accountant-requests/:id/accept', 'POST /v1/team/changes', 'POST /v1/team/confirm/start', 'POST /v1/team/confirm/complete',
  ]),
};

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

export function standingOf(state: EntitlementState): Standing {
  if (state === 'READ_ONLY') return 'read-only';
  if (state === 'LOCKED') return 'locked';
  return 'open';
}

const RANK: Record<Standing, number> = { open: 2, 'read-only': 1, locked: 0 };

/** The best standing across a person's profiles; open with none, so someone with no profile can still create one. */
export function personStanding(states: Iterable<EntitlementState>): Standing {
  let best: Standing | null = null;
  for (const state of states) {
    const standing = standingOf(state);
    if (best === null || RANK[standing] > RANK[best]) best = standing;
  }
  return best ?? 'open';
}

/** Whether the gate refuses `method` on a person-level or path-profile route at this standing. */
export function standingRefuses(standing: Standing, method: string): boolean {
  if (standing === 'open') return false;
  if (standing === 'locked') return true;
  return !SAFE_METHODS.has(method);
}

/** MUT-2687: the link to sign a document is handed over, never kept. MUT-2546: reads that are a POST so what is typed never sits in an address; a read-only profile answers them as it does a GET. */
export const READ_POSTS: ReadonlySet<string> = new Set([
  'POST /v1/search', 'POST /v1/document-requests/:requestId/sign-link',
  // MUT-2813: downloads that are a POST. A read-only business can take its records with it.
  'POST /v1/customers/:customerId/statement/pdf', 'POST /v1/issued-documents/zip-ticket',
  'POST /v1/list-exports',
  // MUT-2875: what a download would be, and the download or print itself. The second writes on an open business, so it
  // asks `lapseRefusal`: read-only, it gives the view copy, records nothing, and refuses to send.
  'POST /v1/issued-documents/download-check', 'POST /v1/issued-documents/:documentId/pdf',
  // MUT-2869: looking before sending, and matching in memory: nothing is stored. Opening a payslip keeps only who opened it.
  'POST /v1/clients/document-request-batches/check', 'POST /v1/clients/messages/preview', 'POST /v1/clients/messages/recipients', 'POST /v1/clients/:profileId/payroll/match-ids',
  'POST /v1/clients/:profileId/payroll/employees/:employeeId/payslips/:payslipId/read', 'POST /v1/profiles/:profileId/payroll/employees/:employeeId/payslips/:payslipId/read',
]);

/** Whether `endpoint` changes nothing. */
export const readsOnly = (method: string, endpoint: string): boolean => SAFE_METHODS.has(method) || READ_POSTS.has(endpoint);

/**
 * MUT-2869 (Basel, 2027-01-02): a read-only business still answers what an accountant's office asked of it. The answer goes
 * to the office through Makhzan; nothing is written in the business's records.
 */
export const ANSWERS_WHILE_READ_ONLY: ReadonlySet<string> = new Set([
  'POST /v1/document-requests/:requestId/documents/:documentId/files', 'POST /v1/document-requests/:requestId/decline',
  'POST /v1/document-requests/:requestId/confirmation/code', 'POST /v1/document-requests/:requestId/confirmation',
]);

/** Whether the gate refuses `endpoint` (`METHOD /hono/:path`) on a profile-scoped route at this standing. */
export function profileGateRefuses(standing: Standing, method: string, endpoint: string): boolean {
  if (standing === 'locked') return !LOCKED_OPEN_ENDPOINTS.has(endpoint);
  return standingRefuses(standing, READ_POSTS.has(endpoint) || ANSWERS_WHILE_READ_ONLY.has(endpoint) || LOCKED_OPEN_ENDPOINTS.has(endpoint) ? 'GET' : method);
}

/**
 * The refusal (D2, D3): 402 SUBSCRIPTION_LAPSED, one code with the state in its details. `until` is the lock date
 * while a trial is read-only, else null. `profileId` is null when the person's standing refused (no one profile).
 */
export function lapsedError(profileId: string | null, entitlement: Pick<Entitlement, 'state' | 'source' | 'until' | 'paused' | 'planLimit' | 'detailsDue' | 'unpaid'>): ApiError {
  if (entitlement.state !== 'READ_ONLY' && entitlement.state !== 'LOCKED') throw new Error(`No lapse to report for ${entitlement.state}`);
  const paused = entitlement.paused === true;
  // MUT-731 (ADR-284, eng review #21): read-only for Starter's business count, not a lapse: its own words and reason,
  // the same 402 so every client's read-only handling applies (old phone builds show their generic read-only message).
  const planLimit = entitlement.planLimit === true;
  return new ApiError('SUBSCRIPTION_LAPSED', entitlement.detailsDue ? DETAILS_DUE_READ_ONLY : entitlement.unpaid ? ON_THE_BILL_READ_ONLY : planLimit ? PLAN_LIMIT_READ_ONLY : lapsedMessage(entitlement.state, paused), {
    profileId,
    state: entitlement.state,
    source: wireSource(entitlement.source),
    until: entitlement.until?.toISOString() ?? null,
    paused,
    ...(entitlement.detailsDue ? { reason: 'BILLING_DETAILS' } : planLimit ? { reason: 'PLAN_LIMIT' } : {}),
  });
}

const DETAILS_DUE_READ_ONLY = 'This business is read-only until its billing details are confirmed; reading and the records export still work';
/** MUT-2813: everyone in the business can meet it, so it doesn't say why. */
const ON_THE_BILL_READ_ONLY = 'This business is read-only; reading and the records export still work';
const PLAN_LIMIT_READ_ONLY = 'This business is read-only on Starter: choose which business stays active, or upgrade; reading and the records export still work';

function lapsedMessage(state: 'READ_ONLY' | 'LOCKED', paused: boolean): string {
  if (state === 'LOCKED') return 'This account is locked until it is subscribed; only Subscribe and Download my records still work';
  // MUT-532: a pause ends on its own (`until`); Billing's Resume now ends it sooner.
  if (paused) return 'This profile is read-only while its plan is paused. Adding and changing records come back when it restarts; reading and the records export still work';
  return 'This profile is read-only: its plan has ended. Subscribe to add or change records; reading and the records export still work';
}
