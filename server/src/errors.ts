import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * The API error contract (plan §11 "consistent error envelopes, stable
 * machine-readable error codes").
 *
 * Every non-2xx response the service produces has the shape
 *   { error: { code, message, details?, requestId } }
 * and `code` is one of ERROR_CODES. Malafat maps these codes to its own
 * user-facing taxonomy (invalid / revoked / missing scope / mismatch /
 * unavailable / rate limited / unexpected) — see the UX brief D13 — so adding
 * a code here is a contract change and must appear in openapi.yaml.
 */
export const ERROR_CODES = {
  /** MUT-360: a Stripe webhook whose Stripe-Signature doesn't verify against this endpoint's secret (or is too old). */
  INVALID_SIGNATURE: 400,
  /** MUT-367: a signup address this service won't mail: `details.reason` is disposable or no-mail. Depends only on the input. */
  EMAIL_NOT_ACCEPTED: 400,
  /** MUT-1752 (ADR-518): a scope this partner app can't hold in this kind of credential. `details`: { provider, kind, scopes }. Nothing is issued. */
  SCOPE_NOT_ALLOWED_FOR_APP: 400,
  UNAUTHENTICATED: 401,
  INVALID_API_KEY: 401,
  API_KEY_REVOKED: 401,
  API_KEY_EXPIRED: 401,
  API_KEY_ENVIRONMENT_MISMATCH: 401,
  ADMIN_UNAUTHORIZED: 401,
  /** MUT-359 (D12): a Resend webhook whose Svix signature doesn't verify against the endpoint's secret (or is too old). */
  INVALID_WEBHOOK_SIGNATURE: 401,
  /** MUT-360 D2: /jobs/* without the Scheduler's X-Job-Token. */
  JOB_UNAUTHORIZED: 401,
  /** MUT-1881: a partner app's backend without (or with the wrong) X-Service-Token on /partner/v1/*. */
  SERVICE_UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  /** MUT-618 (ADR-256 D6): the emailed code is wrong; `details.triesLeft`. The same for every address. */
  SIGN_IN_CODE_WRONG: 401,
  /** MUT-618: no live code for the address: expired, used, replaced by a newer one, killed, or never sent. */
  SIGN_IN_CODE_EXPIRED: 401,
  /** MUT-618: that was the code's last allowed wrong try; it no longer works. */
  SIGN_IN_CODE_TOO_MANY_TRIES: 401,
  SESSION_EXPIRED: 401,
  /** MUT-1176: a paired device whose token ended: revoked, its owner gone, its app disconnected, or unknown (`details.reason`). Pair again. */
  DEVICE_REVOKED: 401,
  /** MUT-1176: a paired device past its year, or unused for 90 days (`details.reason` EXPIRED or IDLE). Pair again. */
  DEVICE_EXPIRED: 401,
  /** MUT-1176: a pairing code that is wrong, used, revoked or past its 10 minutes; the same answer for each. */
  PAIRING_CODE_INVALID: 401,
  INSUFFICIENT_SCOPE: 403,
  /** MUT-1782 (ADR-519): the item is not this app's to switch on or off, or comes with the plan and is not sold. `details`: { key, provider? }. */
  NOT_A_SELLER: 403,
  /** MUT-1782: a key that is not in the entitlements catalog. */
  UNKNOWN_CATALOG_ITEM: 404,
  PRINCIPAL_NOT_ACCEPTED: 403,
  /** MUT-1750 (ADR-518): the key's partner app has no such capability (member sync, step-up key, brand pack are Malafat's). `details`: { capability, provider }. */
  CAPABILITY_NOT_ALLOWED: 403,
  READ_ONLY_PROFILE: 403,
  /** MUT-1711 (ADR-508): the client blocked this accountant's messages; no detail (the grant is unchanged). */
  THREAD_BLOCKED: 403,
  /** MUT-1599: only a note's author edits, deletes or restores it (an issued document's internal notes). No detail. */
  NOT_NOTE_AUTHOR: 403,
  /**
   * MUT-305 (ADR-099): the member's firm role can't do this, though the profile allows it. `details`: `{ domain, role }`
   * or `{ action, role }`. A refusal the profile itself makes (READ_ONLY_PROFILE) wins.
   */
  ROLE_NOT_PERMITTED: 403,
  /**
   * MUT-959 (ADR-512): the Business profile's owner doesn't hold the `team_access` feature, so nobody may invite or manage
   * members there. `details`: { reason: TEAM_ACCESS_REQUIRED }. Members already on the profile keep their access (D6).
   */
  TEAM_ACCESS_REQUIRED: 403,
  /**
   * MUT-507 (ADR-448 decision 2): this kind of profile has no such feature (the invoice inbox is a Business profile's,
   * not a Personal profile's or a firm's). `details`: { profileKind: PERSONAL | FIRM | MALAFAT_FIRM }. Nothing to fix by
   * retrying; another profile may have it.
   */
  PROFILE_KIND_NOT_ALLOWED: 403,
  /**
   * MUT-312 (firm-books §9, D2): a write dated in a firm's closed month (an expense, its approval decision, a receipt
   * approve, an inbox filing, a move; a bill create, change, delete, payment or reversal, MUT-800). `details`: { month, closedThrough } (YYYY-MM). Fixing it
   * means an owner reopening the month.
   */
  PERIOD_CLOSED: 409,
  CROSS_SITE_REQUEST: 403,
  /** MUT-366: the Turnstile check on signup or recovery was missing, failed, or Cloudflare couldn't be asked (fails closed). */
  CHECK_FAILED: 403,
  /** MUT-1274: this business day has its close already (`details.number`, `details.closedAt`). */
  DAY_ALREADY_CLOSED: 409,
  /** MUT-367: the right password for a self-service account the operator hasn't approved yet; no session is issued. */
  ACCOUNT_UNDER_REVIEW: 403,
  /** MUT-237: the typed current password is wrong, or the account is locked. Not 401 — the session is still valid; a
   * 401 here would trip the portal's generic "session expired" handler and sign the person out mid-form. */
  CURRENT_PASSWORD_WRONG: 403,
  /**
   * MUT-333 (ADR-188): the account is closing. During the 30 days' grace a session reaches only GET /v1/me,
   * DELETE /v1/me/closure (keep the account) and sign-out. `details`: { deleteAfter }. Never for an API key.
   */
  ACCOUNT_CLOSING: 403,
  /** BARMAJIYAT_REQUIRED (auth/barmajiyat-door.ts): this person has no linked Barmajiyat account yet. POST /v1/me/barmajiyat-link ends it. */
  BARMAJIYAT_LINK_REQUIRED: 403,
  /** MUT-333 (R18): a profile the person created has other members and no co-owner; closing would delete their work. */
  ACCOUNT_CLOSE_BLOCKED: 409,
  /**
   * MUT-115 (D4): adding a passkey needs a sign-in at most 10 minutes old, or the current password in the request.
   * Not 401, for the same reason as CURRENT_PASSWORD_WRONG: the session is still valid.
   */
  RECENT_SIGN_IN_REQUIRED: 403,
  /**
   * MUT-459 (ADR-212): an operator's passkey step-up didn't verify (another person's passkey, a sign-in or used or expired
   * challenge, a bad signature). Not 401: the session is still valid.
   */
  PASSKEY_NOT_ACCEPTED: 403,
  /**
   * MUT-710 (ADR-274 D1): the first step verified and the person has two-step sign-in on; no session exists yet.
   * `details`: { challengeToken, method totp|email, expiresAt, emailHint? }. Also a setup link's redeem without the
   * second step (D11). 403, not 401, so an old client shows the message instead of "signed out".
   */
  TWO_FACTOR_REQUIRED: 403,
  /** MUT-710 (D3): the second-step code (or recovery code) is wrong; `details.triesLeft` on this challenge. */
  TWO_FACTOR_CODE_WRONG: 403,
  /** MUT-710: the challenge is unknown, expired, already used, or for another purpose; start again. */
  TWO_FACTOR_CHALLENGE_EXPIRED: 403,
  /** MUT-710 (D3): the challenge's fifth wrong code; it no longer works. */
  TWO_FACTOR_TOO_MANY_TRIES: 403,
  /**
   * MUT-710 (D10): issuing needs two-step sign-in on and this session to have passed it. `details.enrolled`: true when
   * it is on but this session predates it (sign in again), false when it needs turning on.
   */
  TWO_FACTOR_SETUP_REQUIRED: 403,
  /** MUT-710 (D6): with the email method an emailed sign-in code is one factor twice: sign in with the password. */
  TWO_FACTOR_USE_PASSWORD: 403,
  /** MUT-710 (D8): two-step sign-in can't be turned off while the person owns a profile that issues documents. */
  TWO_FACTOR_REQUIRED_FOR_ISSUING: 409,
  /** MUT-115 (D12): the person already holds the most passkeys allowed (10); remove one to add another. */
  PASSKEY_LIMIT: 409,
  /**
   * MUT-361 (ADR-181): a session asked a READ_ONLY or LOCKED profile (or a person whose profiles all are) for something
   * its plan no longer allows. `details`: { profileId (null for a person-level refusal), state READ_ONLY|LOCKED,
   * source, until (a trial's lock date, else null) }. Never for an API key.
   */
  SUBSCRIPTION_LAPSED: 402,
  /**
   * MUT-565 (ADR-251): the accountant needs the Accountant plan. On accept (the 4th client book without the plan):
   * `details` { freeLimit, active, inviteExpiresAt }; nothing was written and the invite stays open until it expires.
   * On a client past the free ones while the plan isn't paid (selectProfile): `details` { profileId, freeLimit }.
   * Not 409 ACCOUNTANT_LIMIT-style: that reason is the owner's 5-accountants-per-profile limit.
   */
  ACCOUNTANT_PLAN_REQUIRED: 402,
  // MUT-1013: AI receipt reading needs Solo, Business or Firm on one of the person's profiles.
  PLAN_REQUIRED: 403,
  /** MUT-1094: the records a books-check finding was about changed since the check; the finding is STALE now (run it again). */
  BOOKS_CHECK_STALE: 409,
  /** MUT-1094: a books-check fix or Fix all is past its 30-day undo window. */
  BOOKS_CHECK_UNDO_EXPIRED: 409,
  /** MUT-764 (accountant channel): creating a customer's account needs the operator's approval, which this person doesn't have (or was withdrawn). */
  ACCOUNTANT_NOT_APPROVED: 403,
  /** MUT-765: a provisioned account's claim code is wrong; `details.triesLeft`. The fifth wrong try locks it (CLAIM_CODE_LOCKED). */
  CLAIM_CODE_WRONG: 403,
  /** MUT-765: the claim code took five wrong tries and no longer works; the accountant issues a new one. */
  CLAIM_CODE_LOCKED: 403,
  /** MUT-765 (ACCT-10): a setup action on a customer who has already claimed their account; only the read grant remains. */
  CUSTOMER_CLAIMED: 403,
  /** MUT-1352 (ADR-469): a pilot-phase trial's length can't change once the pilot window has closed (1 Feb 2027 by default). */
  TRIAL_WINDOW_CLOSED: 403,
  /** MUT-1352: another live grant (an operator pilot or plan) covers the customer, so the accountant's trial can't be changed. */
  TRIAL_OTHER_GRANT: 409,
  // MUT-782 (ADR-343): the period is past this step (a confirmed period no longer moves).
  VAT_PERIOD_STATE: 409,
  /**
   * MUT-559 (ADR-245, D4): an accountant invite accepted by someone else: neither the invited address nor a colleague
   * on the same business domain (webmail, disposable and relay domains never match). `details.maskedEmail` names the
   * invited address, mostly hidden, so the person can sign in with it.
   */
  INVITE_EMAIL_MISMATCH: 403,
  /**
   * MUT-560 (ADR-247): a share link refused to its visitor, who has no account: `details.reason` LOCKED (too many wrong
   * PINs; the owner makes a new link), PIN_WRONG (with `details.attemptsLeft`) or VIEWER_LIMIT (3 devices have opened it).
   * Every link that can't be used at all answers 404 NOT_FOUND, reason SHARE_LINK_UNAVAILABLE, the same for every cause.
   */
  SHARE_LINK_REFUSED: 403,
  /** MUT-434 (AC6): the person doesn't hold the per-user feature this needs (MUT-433, e.g. `agent_access`); `details.feature`. */
  FEATURE_NOT_ENABLED: 403,
  NOT_FOUND: 404,
  /**
   * MUT-665: a live statement link its owner turned off. The visitor sees the same calm page as for an unknown link
   * (404 NOT_FOUND, reason STATEMENT_LINK_UNAVAILABLE); the code differs for the owner's tools and the logs only.
   */
  STATEMENT_LINK_OFF: 410,
  /** MUT-665: a statement PDF over the line cap (MAX_STATEMENT_PDF_LINES); pick a shorter period. */
  STATEMENT_TOO_LONG: 422,
  ORGANIZATION_MISMATCH: 409,
  CONFLICT: 409,
  /** MUT-1280 (ADR-564 d7): the books are the accountant's and the Bookkeeper's; owners, Submitters, keys and apps never. */
  LEDGER_ACCOUNTANT_ONLY: 403,
  LEDGER_BUSINESS_ONLY: 409,
  /** MUT-1280: the default currency is the books' home currency. */
  LEDGER_CURRENCY_LOCKED: 409,
  SYSTEM_ACCOUNT: 409,
  ACCOUNT_HAS_LINES: 409,
  ACCOUNT_CODE_TAKEN: 409,
  ACCOUNT_NOT_POSTABLE: 422,
  /** MUT-1286: a hand-written entry. `details.line` is the line's index; `details.difference` what is left over, in the home currency. */
  ENTRY_UNBALANCED: 422,
  CONTROL_ACCOUNT: 422,
  ACCOUNT_ARCHIVED: 422,
  ALREADY_REVERSED: 409,
  /** MUT-1285: `details.rules` counts them by rule (R22–R26). */
  LEDGER_FINDINGS_OPEN: 409,
  YEAR_OPEN_MONTHS: 409,
  YEAR_CLOSED: 409,
  /** MUT-1290 (ADR-565): a ledger event type named in the contract and not taken yet. */
  EVENT_TYPE_NOT_ENABLED: 422,
  /** MUT-2121 (ADR-638): hiding Personal needs another profile the person owns; show one first. */
  NO_OTHER_PROFILE: 409,
  /** MUT-1164: an If-Match that names a stale version of the accounting-export card map; `details.currentVersion`. */
  PRECONDITION_FAILED: 412,
  /**
   * MUT-736/731 (ADR-282): the payer's plan doesn't include this (`details.limit`: taxAuthority; MUT-731 adds the
   * monthly meters and counts). `details.nextPlan` names the plan that does; `details.canUpgrade` says whether it can be
   * bought on this server now. 409, not 402: 402 is the lapse gate's "plan ended". Nothing was done, so the idempotency
   * key is released and the same request succeeds after an upgrade.
   */
  PLAN_LIMIT: 409,
  OPERATION_IN_PROGRESS: 409,
  /** MUT-1184 (§18ב): a document can't go to this contact: no GIVEN digital-document consent, none sent inline; `details.contactKind`. Nothing was recorded. */
  DIGITAL_CONSENT_REQUIRED: 409,
  /** MUT-1435: the mail provider didn't take the message. The copy stays recorded as FAILED; a retry with the same key resends. */
  SEND_FAILED: 502,
  /** MUT-737 (ADR-289): with OPEN_SIGNUP on there is no review: approve and decline are retired (the list stays as history). */
  SIGNUP_REVIEW_RETIRED: 409,
  /** MUT-733 (ADR-293): the account's once-ever over-cap gift was already taken (a later refusal is a hard cap). */
  GIFT_USED: 409,
  /** MUT-733: the gift can't be taken now: PAID_HARD_CAPS off, not a Solo or Business payer, or the meter isn't at its cap. */
  GIFT_NOT_AVAILABLE: 409,
  /** MUT-360: a Stripe reconcile is already running on this instance; the next one runs when it ends. */
  RECONCILE_RUNNING: 409,
  /** MUT-419 (R11): a real trial-mail run in production whose links would point at a loopback origin; `details.origin`. */
  LINK_ORIGIN_LOOPBACK: 409,
  /** MUT-324: the terms version the client accepted (or none) is not the current one; `details.current` names it. */
  TERMS_VERSION_STALE: 409,
  /** MUT-1072: the address sends receipts to another account already (VERIFIED there). Never says which account. */
  SENDER_TAKEN: 409,
  /** MUT-1065: the partner terms are still a draft (the operator hasn't made them final); nobody can accept them yet. */
  TERMS_NOT_FINAL: 409,
  /** MUT-1253: turning AI receipt reading on needs a yes to the current `receipt_ai` agreement (PUT /v1/me/consents/receipt_ai) first. */
  AI_AGREEMENT_REQUIRED: 409,
  /** MUT-1647: an answer to an AI reading ask that is not the one due now (a stale client); nothing was spent. */
  ASK_NOT_DUE: 409,
  /** MUT-1233: the product-news month was already sent; its text can no longer be changed. */
  PRODUCT_NEWS_SENT: 409,
  /** MUT-1240: closing a support thread needs an outcome (product_fix, guide or answer). */
  SUPPORT_OUTCOME_REQUIRED: 409,
  /** MUT-1711 (ADR-508): the accountant's access to this profile ended; its conversation is read-only for the client. */
  THREAD_ENDED: 409,
  /** MUT-1563 (ADR-747): the document inquiry was closed; the accountant asks again instead. */
  INQUIRY_CLOSED: 409,
  /** MUT-2258 (ADR-661): the review item is closed; its record stays readable. */
  REVIEW_CLOSED: 409,
  /** MUT-2258: the decision names a version that is not the item's latest sent one (a newer version came in). */
  REVIEW_VERSION_STALE: 409,
  /** MUT-2258: confirm or correct without a meeting answer to confirm. */
  REVIEW_NOT_MEETING: 409,
  /** MUT-2258: the latest version already has the reviewer's decision (`details.confirm` when a meeting answer waits for his Confirm or Correct). */
  REVIEW_ALREADY_DECIDED: 409,
  /** MUT-2258: an approval before the reviewer set the name shown on reviewed pages (PUT /v1/reviews/me/profile). */
  REVIEWER_NAME_REQUIRED: 409,
  /** MUT-2258 (ADR-661 §7): a review item may carry no customer data; `details.field`, `details.kind` (email, phone, israeli_id, iban, card). Never the value. */
  REVIEW_PERSONAL_DATA: 409,
  /** MUT-2258: Undo of a decision after its 10 seconds, or of one already withdrawn. */
  REVIEW_WITHDRAW_EXPIRED: 409,
  /** MUT-1245 (ADR-500): the requester's plan has no call left this quarter (support settings' callAllowance); details { plan, allowance, used, reply }. */
  CALL_NOT_IN_PLAN: 409,
  /** MUT-1297: the profile has no copies address yet (GET /v1/invoice-copies makes it); nothing to switch or replace. */
  NO_ADDRESS: 409,
  /** MUT-235: a setup link that can no longer set a password; `details.state` is expired | used | superseded | invalid. */
  SETUP_LINK_UNUSABLE: 410,
  /**
   * MUT-1456 (ADR-475): was /v1/expense-groups* while PROJECTS_V2 was on. Unused since MUT-2470 (ADR-749): groups stay,
   * as events beside projects. Kept in the vocabulary so a client that knows it still parses it.
   */
  GONE_USE_PROJECTS: 410,
  /**
   * MUT-1297 (ADR-458 decision 5): the inbound webhook, for mail to a copies address that is unknown, turned off or
   * replaced (or INVOICE_COPIES off). Nothing is stored; the Worker refuses the mail at SMTP (550), so the sending system
   * tells its user.
   */
  ADDRESS_NOT_ACCEPTING: 410,
  /**
   * MUT-1883 (ADR-542): a retired route a partner app may still call, kept so its retries stop; `details.reason` names it
   * (BRAND_PACK_RETIRED: Malafat's brand-pack push; the business profile is edited in MTB3A and read through the
   * business-identity door).
   */
  GONE: 410,
  VALIDATION_FAILED: 422,
  /** MUT-1323: the detailed VAT report isn't offered for these months; `details.reason` NOT_LICENSED_DEALER, ISSUES_ELSEWHERE, PERIOD_OPEN or NOT_A_VAT_PERIOD. */
  NOT_AVAILABLE: 422,
  /** MUT-1233: a product-news draft needs a subject and a body in Arabic and English before it can be approved; `details.problems` names the languages. */
  PRODUCT_NEWS_INCOMPLETE: 422,
  /** MUT-980: a message body has a currency sign or code beside a number (no amounts in messages, ADR-159 §5). */
  AMOUNT_NOT_ALLOWED: 422,
  /** MUT-980: a template with no language body (or only blank ones). */
  EMPTY_BODY: 422,
  /** MUT-980: a body names a variable outside the six fixed ones; `details.names`. */
  UNKNOWN_VARIABLE: 422,
  /** MUT-981: a scheduled time outside 08:30 to 20:30 in Jerusalem (push and email never go 21:00 to 08:30). */
  QUIET_HOURS: 422,
  /** MUT-981: a scheduled time in the past. */
  PAST: 422,
  /** MUT-981: the recipients are not the ones the accountant confirmed any more; `details.count` is the list now. Check again. */
  RECIPIENTS_CHANGED: 409,
  /** MUT-1072: a disposable, relay or MTB3A address can't be a receipts sender. */
  SENDER_ADDRESS_REFUSED: 422,
  /** MUT-1072: the account already has SENDERS_PER_ACCOUNT_MAX live senders; `details.max`. */
  SENDER_LIMIT: 422,
  IDEMPOTENCY_KEY_REUSED: 422,
  IDEMPOTENCY_KEY_REQUIRED: 422,
  /** MUT-360: a Stripe webhook body over 256 KB. */
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  /** MUT-1636: a bulk send's filter matched more documents than one send takes (`details.count`, `details.max`). */
  TOO_MANY: 422,
  INTERNAL: 500,
  /** MUT-360 review: a reconcile that could not list Stripe at all (bad or under-scoped key, Stripe down); details carry the summary. */
  RECONCILE_FAILED: 502,
  /** MUT-362: Stripe didn't answer a Checkout, Customer Portal or customer call in time; trying again shortly may work. */
  STRIPE_UNAVAILABLE: 502,
  /** MUT-642: the public company/nonprofit registry (data.gov.il) didn't answer in time; the person types the details. */
  REGISTRY_UNAVAILABLE: 502,
  /** MUT-571/572: the Tax Authority's Open API did not answer, or failed; nothing was issued. */
  TAX_AUTHORITY_UNAVAILABLE: 502,
  /** BAR-38: a Barmajiyat service MTB3A leans on (the email-code service) did not answer; nothing was changed. */
  SERVICE_UNAVAILABLE: 503,
  ATTACHMENTS_NOT_CONFIGURED: 503,
  /** MUT-2009: the malware scanner did not answer, so an uploaded file could not be checked; nothing was stored. `details.reason` SCAN_UNAVAILABLE. */
  SCAN_UNAVAILABLE: 503,
  /** MUT-360: no Stripe keys on this server, so neither the webhook nor reconcile can run. */
  BILLING_NOT_CONFIGURED: 503,
  /** MUT-359: the Resend webhook has no signing secret on this server. */
  MAILER_NOT_CONFIGURED: 503,
  SMS_NOT_CONFIGURED: 503,
  /** MUT-360 D2: no job token on this server; /jobs/* refuses everything rather than compare an empty one. */
  JOBS_NOT_CONFIGURED: 503,
  /** MUT-1881: no service token for this partner app on this server; /partner/v1/* refuses everything. */
  PARTNER_SERVICE_NOT_CONFIGURED: 503,
  /** MUT-434: no PORTAL_ORIGIN (the issuer) or no OAUTH_DERIVE_KEY, so the OAuth endpoints and /mcp are off. */
  OAUTH_NOT_CONFIGURED: 503,
  /** MUT-228: no reference rates to serve (provider down or unusable, and nothing servable cached on this instance; or not configured). */
  FX_RATES_UNAVAILABLE: 503,
  /** MUT-641 (ADR-265): this server has no document signer (production until the certificate is in place); nothing was sent. */
  SIGNING_NOT_CONFIGURED: 503,
  /** MUT-641: the signing key or the time-stamp authority failed; nothing was sent, a retry with the same key may work. */
  SIGNING_UNAVAILABLE: 503,
  /** MUT-1244: the AI model failed to write a support draft (timeout, quota, outage); nothing was written to the thread. */
  SUPPORT_DRAFT_UNAVAILABLE: 502,
  /** MUT-1478: the cheque reader (the OCR service) timed out or did not answer; nothing was kept and the fields can be typed. */
  CHEQUE_READ_UNAVAILABLE: 504,
  /** MUT-293: the calling phone build is below the configured floor for its platform; details carry { platform, minimumBuild }. */
  APP_UPDATE_REQUIRED: 426,
  /** MUT-551 (release gate RF-2): MAINTENANCE_MODE is on; every phone request (X-App-Platform) answers this until it's off. */
  MAINTENANCE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

/**
 * MUT-830: codes that say a feature is deliberately off (or has nothing to serve) on this server. They are answered and
 * logged but never reported to Sentry: a bot probing a disabled route must not spend the daily cap. Every
 * `*_NOT_CONFIGURED` code is in by suffix, so a new one is covered; `FX_RATES_UNAVAILABLE` is added by name. The scrub
 * contract's `serverIgnoredCodes` is the list the reporter reads; a test keeps the two equal.
 */
export const CONFIGURATION_STATE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  ...(Object.keys(ERROR_CODES) as ErrorCode[]).filter((code) => code.endsWith('_NOT_CONFIGURED')),
  'FX_RATES_UNAVAILABLE',
]);

export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: ContentfulStatusCode;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ApiError';
    this.code = code;
    this.status = ERROR_CODES[code] as ContentfulStatusCode;
    this.details = details;
  }

  toEnvelope(requestId: string): ErrorEnvelope {
    const error: ErrorEnvelope['error'] = { code: this.code, message: this.message, requestId };
    if (this.details !== undefined) error.details = this.details;
    return { error };
  }
}

/**
 * MUT-120 / MUT-182: a profile a person owns — their built-in personal one or
 * one they created — belongs to that person and to no external system, so it
 * is never bound, issued an API key, granted to or provisioned into anyone
 * else, or revoked from its owner. MUT-373 (ADR-163): the one exception is an
 * operator grant with role OWNER, which adds a co-owner to an owned Business
 * profile (memberships.grantOwner); every other grant still refuses here. Every one of those doors refuses through
 * this one helper. An existing CONFLICT with a reason, not a new code (a new
 * code is a contract change Malafat maps): PERSONAL_PROFILE on the built-in
 * profile, as MUT-120 published it, and OWNED_PROFILE on any other.
 */
export function ownedProfileConflict(organization: { personalOwnerUserId: string | null }, message: string): ApiError {
  return new ApiError('CONFLICT', message, { reason: organization.personalOwnerUserId ? 'PERSONAL_PROFILE' : 'OWNED_PROFILE' });
}

/** MUT-565 (ADR-251): one wording for both places the Accountant plan is needed (accept and selectProfile). */
export function accountantPlanRequired(details: { profileId: string; freeLimit: number } | { freeLimit: number; active: number; inviteExpiresAt: string }): ApiError {
  return new ApiError('ACCOUNTANT_PLAN_REQUIRED', `You read ${details.freeLimit} client books for free; the Accountant plan opens more`, details);
}

/** MUT-863: where in the signing path a failure happened. */
export type SigningStage = 'kms' | 'certificate' | 'chain' | 'timestamp' | 'unknown';

/**
 * MUT-863: why a SIGNING_UNAVAILABLE happened, as two short labels the report can group on. The provider's own error
 * (its message can quote the document or a name) never goes in: `stage` and `code` are derived, never copied text.
 */
export class SigningFailureCause extends Error {
  constructor(
    readonly stage: SigningStage,
    /** The provider's error code or the error's class name; letters, digits and `_.-` only, at most 40. */
    readonly code: string,
  ) {
    super(`signing ${stage} failed (${code})`);
    this.name = 'SigningFailureCause';
  }
}

const SAFE_CODE = /^[A-Za-z0-9_.-]{1,40}$/;

/** The stage and code of a signer error, from its class, its `code` and the wording of the signer's own messages. */
export function signingFailureCause(error: unknown): SigningFailureCause {
  const record = typeof error === 'object' && error !== null ? (error as { name?: unknown; code?: unknown; message?: unknown }) : {};
  const candidates = [record.code, record.name];
  const code = candidates.map((value) => (typeof value === 'number' ? String(value) : value)).find((value): value is string => typeof value === 'string' && SAFE_CODE.test(value)) ?? 'unknown';
  const text = typeof record.message === 'string' ? record.message : '';
  const stage: SigningStage = /time-?stamp/i.test(text) ? 'timestamp' : /\bKMS\b/.test(text) ? 'kms' : /chain/i.test(text) ? 'chain' : /certificate/i.test(text) ? 'certificate' : 'unknown';
  return new SigningFailureCause(stage, code);
}
