import { apiErrorReason, type ApiError } from '../api/client';

/**
 * MUT-1952: every code the issue path (POST /v1/issued-documents and its preview) can answer, and the message the issue
 * drawer shows for it. A `details.reason` wins over the envelope `code`. The test (`issueRefusals.test.ts`) reads the
 * server's issuing sources and fails when a code has no entry here, so a new refusal never reaches the person silently.
 *
 * `GENERIC` is `hosted.issue.failed`: the codes with no message of their own yet. New copy needs Basel's approval
 * (follow-up of MUT-1952), so none is invented here; the list of codes still on it is `GENERIC_CODES`.
 */
export const GENERIC = 'hosted.issue.failed';

const REFUSAL = (code: string) => `hosted.issue.refusals.${code}`;

/** Codes whose message already exists under `hosted.issue.refusals`. */
export const OWN_MESSAGE_CODES = [
  'ENTRY_MISMATCH',
  'DATE_BEFORE_LAST_DOCUMENT',
  'ORIGINAL_PAID',
  'EXCEEDS_OUTSTANDING',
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
] as const;

/** Codes that mean an existing message under another key. */
const REUSED: Record<string, string> = {
  // The business details are the setup's step: the same line.
  ISSUER_DETAILS_REQUIRED: REFUSAL('ISSUING_SETUP_INCOMPLETE'),
  // No rate: the banner's own line (it also offers Try again and Set a rate).
  FX_RATE_UNAVAILABLE: 'hosted.issue.fx.noRate',
};

/** Codes with no message of their own: they show the general failure line. */
export const GENERIC_CODES = [
  // The Tax Authority's answers (MUT-572, MUT-1953)
  'TAX_AUTHORITY_UNAVAILABLE',
  'ALLOCATION_HELD',
  'ALLOCATION_REFUSED',
  'ALLOCATION_GRANT_NUMBER_MOVED',
  // MUT-1952 (ADR-560): the owner re-sent an issue without a number before the accountant approved; the portal's held choices (own copy) replace this line.
  'ACCOUNTANT_APPROVAL_REQUIRED',
  // Our own checks
  'AMOUNT_INVALID',
  'COUNTRY_LOCKED',
  'CHEQUE_DETAILS_REQUIRED',
  'CURRENCY_MISMATCH',
  'CURRENCY_NOT_SUPPORTED',
  'DESCRIPTION_REQUIRED',
  'DESCRIPTION_TOO_LONG',
  'FEATURE_OFF',
  'FIELD_NOT_ALLOWED_FOR_TYPE',
  'FX_RATE_FIXED_BY_ORIGINAL',
  'FX_RATE_INVALID',
  'FX_RATE_NOT_APPLICABLE',
  'JURISDICTION_NOT_LIVE',
  'LINES_REQUIRED',
  'PAID_PART_NOT_ALLOWED',
  'PAYMENT_OR_PAYMENTS',
  'REFERENCE_REQUIRED',
  'TOO_MANY_LINES',
  'VAT_ID_INVALID',
  'VAT_TREATMENT_FIXED_BY_ORIGINAL',
  'VAT_TREATMENT_NOT_APPLICABLE',
  // The envelope: what the request, the session or the server answers before or around the issue
  'CONFLICT',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'SESSION_EXPIRED',
  'INSUFFICIENT_SCOPE',
  'READ_ONLY_PROFILE',
  'PERIOD_CLOSED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'OPERATION_IN_PROGRESS',
  'RATE_LIMITED',
  'INTERNAL',
  'NETWORK',
  'UNKNOWN',
] as const;

/**
 * Codes that have their own prompt in the drawer (the two-step prompt, the plan notice, the client's number fix). They
 * keep the general line here: when the prompt is not on screen, the drawer falls back to the refusal line.
 */
export const PROMPT_CODES = ['TWO_FACTOR_SETUP_REQUIRED', 'TWO_STEP_REQUIRED', 'PLAN_LIMIT', 'CUSTOMER_TAX_ID_REQUIRED'] as const;

export const ISSUE_REFUSAL_KEYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(OWN_MESSAGE_CODES.map((code) => [code, REFUSAL(code)])),
  ...REUSED,
  ...Object.fromEntries([...GENERIC_CODES, ...PROMPT_CODES].map((code) => [code, GENERIC])),
};

/** The message key for a refusal: its `details.reason`, else its code, else the general failure. */
export function issueRefusalKey(error: ApiError): string {
  const reason = apiErrorReason(error);
  return (reason && ISSUE_REFUSAL_KEYS[reason]) || ISSUE_REFUSAL_KEYS[error.code] || GENERIC;
}
