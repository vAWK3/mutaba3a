import { apiErrorReason, type ApiError } from '../api/client';

/**
 * MUT-1952: every code the issue path (POST /v1/issued-documents and its preview) can answer, the message the issue
 * drawer shows for it, and what the person can do next. A `details.reason` wins over the envelope `code`. The test
 * (`issueRefusals.test.ts`) reads the server's issuing sources and fails when a code has no entry here, so a new refusal
 * never reaches the person silently.
 *
 * Part 2 (the approved copy deck, `.claude/designs/mut-1952-refusals-copy.md`): each code belongs to a group that has its own
 * line (`hosted.issue.refusals.<GROUP>`), the actions the banner offers, whether Ask for help goes to the accountant, to
 * the accountant and support (a system fault), or nowhere (the person is signed out or offline). `GENERIC` is `hosted.issue.failed`: the unknown codes, and the server-fault line.
 */
export const GENERIC = 'hosted.issue.failed';

const REFUSAL = (code: string) => `hosted.issue.refusals.${code}`;

/** What the banner can offer; each is one tap. The held owner's Cancel is the banner's own (`IssueRefusalBanner`). */
export type RefusalAction = 'check_client' | 'manual_number' | 'retry' | 'connect' | 'open_setup' | 'sign_in' | 'cancel_invoice';

/** Where Ask for help goes: the accountant (support when there is none), both (a system fault), or nowhere. */
export type HelpKind = 'accountant' | 'system' | 'none';

export interface RefusalEntry {
  /** The message key. */
  key: string;
  /** The copy deck's group (also the analytics `group`). */
  group: string;
  actions: readonly RefusalAction[];
  help: HelpKind;
}

interface EntryOptions {
  key?: string;
  actions?: readonly RefusalAction[];
  help?: HelpKind;
}

const entry = (group: string, options: EntryOptions = {}): RefusalEntry => ({
  key: options.key ?? REFUSAL(group),
  group,
  actions: options.actions ?? [],
  help: options.help ?? 'accountant',
});

/** Codes whose message already exists under `hosted.issue.refusals` (part 1). */
export const OWN_MESSAGE_CODES = [
  'ENTRY_MISMATCH',
  'DATE_BEFORE_LAST_DOCUMENT',
  'ORIGINAL_PAID',
  'EXCEEDS_OUTSTANDING',
  'RECEIPT_ALREADY_DOCUMENTED',
  'RECEIPT_PAYS_INVOICE',
  'RECEIPT_REVERSED',
  'AMOUNT_MISMATCH',
  'REQUEST_SETTLED',
  'ISSUING_SETUP_INCOMPLETE',
  'MATTER_REQUIRED',
  'PROJECT_CUSTOMER_MISMATCH',
  'DATE_BEFORE_ORIGINAL',
  'QUANTITY_INVALID',
  'DISCOUNT_INVALID',
  'TOTAL_NOT_POSITIVE',
  'EXEMPT_DEALER_TAX_INVOICE',
  'ALLOCATION_NUMBER_REQUIRED',
  'ALLOCATION_NUMBER_INVALID',
  'ALLOCATION_NOT_NEEDED',
  'TAX_AUTHORITY_NOT_CONNECTED',
  'DATE_BEFORE_CREDIT_NOTE',
  'ORIGINAL_CHANGED',
  'ZERO_RATED_NEEDS_FOREIGN_CUSTOMER',
  'EXTERNAL_INVOICE_ATTACHED',
  'ALLOCATION_NUMBER_MOVED',
  'CREDIT_EXCEEDS_ORIGINAL',
  'BILLING_COUNTRY_REQUIRED',
  'TAX_NOT_SET',
  'TAX_RATE_REQUIRED',
  'TAX_RATE_NOT_ON_ORIGINAL',
] as const;

/** The refusals of an allocation number: each offers Enter a number by hand (Basel, 2026-12-14). */
export const ALLOCATION_REFUSAL_CODES = ['ALLOCATION_REFUSED', 'ALLOCATION_HELD', 'ACCOUNTANT_APPROVAL_REQUIRED', 'TAX_AUTHORITY_UNAVAILABLE', 'TAX_AUTHORITY_NOT_CONNECTED'] as const;

/** MUT-1975: the refusals the convert drawer shows under a field instead of the banner (the share, the valid-until, the outcome). */
export const FIELD_CODES = ['SHARE_INVALID', 'SHARE_EXCEEDS_REMAINING', 'VALID_UNTIL_INVALID', 'CONVERT_OUTCOME_REQUIRED'] as const;

/** The held refusals: the Tax Authority put the number on hold (409 ALLOCATION_HELD), or the issue went ahead before the accountant approved. */
export const HELD_CODES = ['ALLOCATION_HELD', 'ACCOUNTANT_APPROVAL_REQUIRED'] as const;

const HELD = entry('ALLOCATION_HELD', { actions: ['manual_number', 'cancel_invoice'] });
const NOT_ISSUED = entry('NOT_ISSUED', { help: 'system' });
const SERVER = entry('SERVER', { key: GENERIC, actions: ['retry'], help: 'system' });
const SESSION = entry('SESSION', { actions: ['sign_in'], help: 'none' });
const ROLE = entry('ROLE');
const own = (code: string, options: Omit<EntryOptions, 'key'> = {}) => entry(code, { ...options, key: REFUSAL(code) });

/** Every code, its group and what the person can do. */
export const ISSUE_REFUSALS: Readonly<Record<string, RefusalEntry>> = {
  // The Tax Authority's answers (MUT-572, MUT-1953)
  ALLOCATION_REFUSED: entry('ALLOCATION_REFUSED', { actions: ['check_client', 'manual_number'] }),
  ALLOCATION_HELD: HELD,
  // MUT-1952 (ADR-560): the owner's issue without a number went ahead before the accountant approved: still held.
  ACCOUNTANT_APPROVAL_REQUIRED: HELD,
  TAX_AUTHORITY_UNAVAILABLE: entry('TAX_AUTHORITY_UNAVAILABLE', { actions: ['retry', 'manual_number'] }),
  ALLOCATION_GRANT_NUMBER_MOVED: entry('ALLOCATION_GRANT_NUMBER_MOVED', { help: 'system' }),
  TAX_AUTHORITY_NOT_CONNECTED: own('TAX_AUTHORITY_NOT_CONNECTED', { actions: ['connect', 'manual_number'] }),
  // Part 1's lines: the action only
  ISSUING_SETUP_INCOMPLETE: own('ISSUING_SETUP_INCOMPLETE', { actions: ['open_setup'] }),
  ISSUER_DETAILS_REQUIRED: entry('ISSUING_SETUP_INCOMPLETE', { key: REFUSAL('ISSUING_SETUP_INCOMPLETE'), actions: ['open_setup'] }),
  ALLOCATION_NUMBER_REQUIRED: own('ALLOCATION_NUMBER_REQUIRED'),
  ALLOCATION_NUMBER_INVALID: own('ALLOCATION_NUMBER_INVALID'),
  ALLOCATION_NUMBER_MOVED: own('ALLOCATION_NUMBER_MOVED'),
  ALLOCATION_NOT_NEEDED: own('ALLOCATION_NOT_NEEDED'),
  DATE_BEFORE_LAST_DOCUMENT: own('DATE_BEFORE_LAST_DOCUMENT'),
  DATE_BEFORE_ORIGINAL: own('DATE_BEFORE_ORIGINAL'),
  DATE_BEFORE_CREDIT_NOTE: own('DATE_BEFORE_CREDIT_NOTE'),
  ORIGINAL_PAID: own('ORIGINAL_PAID'),
  EXCEEDS_OUTSTANDING: own('EXCEEDS_OUTSTANDING'),
  // MUT-2167/2168 (ADR-642): a tax invoice for a receipt or a transaction invoice's open amount.
  RECEIPT_ALREADY_DOCUMENTED: own('RECEIPT_ALREADY_DOCUMENTED'),
  RECEIPT_PAYS_INVOICE: own('RECEIPT_PAYS_INVOICE'),
  RECEIPT_REVERSED: own('RECEIPT_REVERSED'),
  AMOUNT_MISMATCH: own('AMOUNT_MISMATCH'),
  REQUEST_SETTLED: own('REQUEST_SETTLED'),
  CREDIT_EXCEEDS_ORIGINAL: own('CREDIT_EXCEEDS_ORIGINAL'),
  // MUT-2420 (ADR-785): a business whose country sets no tax, and one that hasn't confirmed its country.
  BILLING_COUNTRY_REQUIRED: own('BILLING_COUNTRY_REQUIRED'),
  TAX_NOT_SET: own('TAX_NOT_SET', { actions: ['open_setup'] }),
  TAX_RATE_REQUIRED: own('TAX_RATE_REQUIRED'),
  TAX_RATE_NOT_ON_ORIGINAL: own('TAX_RATE_NOT_ON_ORIGINAL'),
  TOTAL_NOT_POSITIVE: own('TOTAL_NOT_POSITIVE'),
  QUANTITY_INVALID: own('QUANTITY_INVALID'),
  DISCOUNT_INVALID: own('DISCOUNT_INVALID'),
  ORIGINAL_CHANGED: own('ORIGINAL_CHANGED', { actions: ['retry'] }),
  MATTER_REQUIRED: own('MATTER_REQUIRED'),
  PROJECT_CUSTOMER_MISMATCH: own('PROJECT_CUSTOMER_MISMATCH'),
  ENTRY_MISMATCH: own('ENTRY_MISMATCH'),
  EXTERNAL_INVOICE_ATTACHED: own('EXTERNAL_INVOICE_ATTACHED'),
  EXEMPT_DEALER_TAX_INVOICE: own('EXEMPT_DEALER_TAX_INVOICE'),
  ZERO_RATED_NEEDS_FOREIGN_CUSTOMER: own('ZERO_RATED_NEEDS_FOREIGN_CUSTOMER'),
  // MUT-1975 (ADR-627): a quote and its conversion, each its own line. The share, the valid-until and the outcome codes
  // also mark their field (the drawer); QUOTE_CHANGED reloads the convert start (the drawer), so its line says so.
  VALID_UNTIL_INVALID: own('VALID_UNTIL_INVALID', { help: 'none' }),
  NOT_A_QUOTE: own('NOT_A_QUOTE'),
  QUOTE_FULLY_CONVERTED: own('QUOTE_FULLY_CONVERTED', { help: 'none' }),
  QUOTE_CANCELLED: own('QUOTE_CANCELLED', { help: 'none' }),
  // MUT-2545 (ADR-764): the last round can't be followed by another.
  QUOTE_REPLACED: own('QUOTE_REPLACED', { help: 'none' }),
  QUOTE_ACCEPTED: own('QUOTE_ACCEPTED', { help: 'none' }),
  QUOTE_INVOICED: own('QUOTE_INVOICED', { help: 'none' }),
  // MUT-2219 (MUT-2008): a second issue of one repeat date; the first document stands.
  REPEAT_ALREADY_ISSUED: own('REPEAT_ALREADY_ISSUED', { help: 'none' }),
  QUOTE_TARGET_NOT_ALLOWED: own('QUOTE_TARGET_NOT_ALLOWED'),
  QUOTE_MISMATCH: own('QUOTE_MISMATCH', { help: 'none' }),
  QUOTE_CHANGED: own('QUOTE_CHANGED', { help: 'none' }),
  SHARE_INVALID: own('SHARE_INVALID', { help: 'none' }),
  SHARE_EXCEEDS_REMAINING: own('SHARE_EXCEEDS_REMAINING', { help: 'none' }),
  CONVERT_OUTCOME_REQUIRED: own('CONVERT_OUTCOME_REQUIRED', { help: 'none' }),
  // No rate: the banner's own line (it also offers Try again and Set a rate).
  FX_RATE_UNAVAILABLE: entry('FX_RATE_UNAVAILABLE', { key: 'hosted.issue.fx.noRate', actions: ['retry'] }),
  // Our own checks (copy deck, section 2)
  LINES_REQUIRED: entry('LINES_COUNT'),
  TOO_MANY_LINES: entry('LINES_COUNT'),
  DESCRIPTION_REQUIRED: entry('DESCRIPTION'),
  DESCRIPTION_TOO_LONG: entry('DESCRIPTION'),
  AMOUNT_INVALID: entry('PRICE_NEGATIVE'),
  CURRENCY_NOT_SUPPORTED: entry('CURRENCY'),
  CURRENCY_MISMATCH: entry('CURRENCY'),
  FX_RATE_INVALID: entry('FX_RATE_FORMAT'),
  CHEQUE_DETAILS_REQUIRED: entry('CHEQUE_DETAILS'),
  REFERENCE_REQUIRED: entry('PAID_BY'),
  VAT_ID_INVALID: entry('VAT_ID', { actions: ['open_setup'] }),
  // Codes the form cannot cause (a stale client or a flag out of step): one line, and Ask for help
  FEATURE_OFF: NOT_ISSUED,
  FIELD_NOT_ALLOWED_FOR_TYPE: NOT_ISSUED,
  // MUT-1956 (S4): the drawer always sends a client or Skip, so only a stale client meets it.
  CUSTOMER_OR_SKIP_REQUIRED: NOT_ISSUED,
  PAID_PART_NOT_ALLOWED: NOT_ISSUED,
  PAYMENT_OR_PAYMENTS: NOT_ISSUED,
  FX_RATE_NOT_APPLICABLE: NOT_ISSUED,
  FX_RATE_FIXED_BY_ORIGINAL: NOT_ISSUED,
  VAT_TREATMENT_NOT_APPLICABLE: NOT_ISSUED,
  VAT_TREATMENT_FIXED_BY_ORIGINAL: NOT_ISSUED,
  COUNTRY_LOCKED: NOT_ISSUED,
  COUNTRY_FROM_BILLING: NOT_ISSUED,
  FIELD_NOT_FOR_COUNTRY: NOT_ISSUED,
  TAX_RATE_SET_BY_COUNTRY: NOT_ISSUED,
  APP_UPDATE_REQUIRED: NOT_ISSUED,
  JURISDICTION_NOT_LIVE: NOT_ISSUED,
  VALIDATION_FAILED: NOT_ISSUED,
  CONFLICT: NOT_ISSUED,
  NOT_FOUND: NOT_ISSUED,
  IDEMPOTENCY_KEY_REQUIRED: NOT_ISSUED,
  IDEMPOTENCY_KEY_REUSED: NOT_ISSUED,
  INSUFFICIENT_SCOPE: NOT_ISSUED,
  // The session, the server and the network (section 4)
  UNAUTHENTICATED: SESSION,
  SESSION_EXPIRED: SESSION,
  READ_ONLY_PROFILE: ROLE,
  ROLE,
  PERIOD_CLOSED: entry('PERIOD_CLOSED'),
  RATE_LIMITED: entry('RATE_LIMITED', { actions: ['retry'] }),
  OPERATION_IN_PROGRESS: entry('IN_PROGRESS', { actions: ['retry'] }),
  INTERNAL: SERVER,
  UNKNOWN: SERVER,
  NETWORK: entry('OFFLINE', { actions: ['retry'], help: 'none' }),
};

/**
 * Codes that have their own prompt in the drawer (the two-step prompt, the plan notice, the client's number fix). They
 * keep the general line here: when the prompt is not on screen, the drawer falls back to the refusal line.
 */
export const PROMPT_CODES = ['TWO_FACTOR_SETUP_REQUIRED', 'TWO_STEP_REQUIRED', 'PLAN_LIMIT', 'CUSTOMER_TAX_ID_REQUIRED'] as const;

/** Codes with no message of their own yet: none, every code has its approved line. A new code waits here for its copy. */
export const GENERIC_CODES: readonly string[] = [];

const PROMPT_ENTRY: RefusalEntry = { key: GENERIC, group: 'PROMPT', actions: [], help: 'accountant' };

export const ISSUE_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(ISSUE_REFUSALS).map(([code, e]) => [code, e.key])),
  ...Object.fromEntries([...GENERIC_CODES, ...PROMPT_CODES].map((code) => [code, GENERIC])),
};

/** The distinct groups, in order of first appearance. */
export const ISSUE_REFUSAL_GROUPS: readonly string[] = [...new Set(Object.values(ISSUE_REFUSALS).map((e) => e.group))];

const isPrompt = (code: string) => (PROMPT_CODES as readonly string[]).includes(code);

/** The refusal's reason when the map knows it, else its code. */
export function issueRefusalCodeOf(error: ApiError): string {
  const reason = apiErrorReason(error);
  return reason && (reason in ISSUE_REFUSALS || isPrompt(reason)) ? reason : error.code;
}

/** The entry for a refusal: its `details.reason`, else its code, else the server-fault one (an unknown code). */
export function issueRefusalEntry(error: ApiError): RefusalEntry {
  const code = issueRefusalCodeOf(error);
  return ISSUE_REFUSALS[code] ?? (isPrompt(code) ? PROMPT_ENTRY : SERVER);
}

/** The message key for a refusal: its `details.reason`, else its code, else the general failure. */
export function issueRefusalKey(error: ApiError): string {
  const reason = apiErrorReason(error);
  return (reason && ISSUE_REFUSAL_KEYS[reason]) || ISSUE_REFUSAL_KEYS[error.code] || GENERIC;
}

export const isHeldRefusal = (error: ApiError): boolean => (HELD_CODES as readonly string[]).includes(issueRefusalCodeOf(error));

export const isAllocationRefusal = (error: ApiError): boolean => (ALLOCATION_REFUSAL_CODES as readonly string[]).includes(issueRefusalCodeOf(error));
