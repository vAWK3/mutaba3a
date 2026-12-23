/**
 * MUT-735 (ADR-281): what is metered, in closed vocabularies. Kinds, meters, doors and details are checked here, in
 * code, never by a Postgres enum, so a new kind needs no migration. Pure.
 *
 * Privacy (brief §2.10): a usage row holds counts and these codes only. Never an amount, a name, an email, a client or
 * free text: `assertDetail` refuses anything outside a kind's vocabulary.
 */

export const USAGE_KINDS = [
  'DOCUMENT_ISSUED',
  'SCAN',
  'EXTERNAL_INVOICE_READ',
  'ALLOCATION_REQUESTED',
  'PROFILE_CREATED',
  'PARTNER_ADDED',
  'PARTNER_REMOVED',
  'RECORDS_EXPORTED',
  'PERIOD_DOWNLOAD',
  'UNIFORM_FILE',
  'MCP_TOOL_CALL',
  'MAIL_SENT',
  // MUT-1013 (epic MUT-1006): a receipt read by the AI fallback (capped), and a text-only category pick (metered only).
  'AI_READ',
  'AI_CATEGORY',
  // MUT-1072 (epic MUT-1067): a receipt filed from a forwarded email (MUT-1073 records it; capped, separate from SCAN).
  'EMAIL_RECEIPT',
  // MUT-981 (epic MUT-977): one client book an accountant's message went to (counted at dispatch; capped).
  'ACCOUNTANT_MESSAGE',
  // MUT-1715 (MUT-1189): a test an accountant sent to themself; stored nowhere else. On no meter; the daily test cap counts these.
  'ACCOUNTANT_MESSAGE_TEST',
  // MUT-992 (epic MUT-989): a file on an employee's checklist; MUT-994's payslips (reserved here). Metered, never capped.
  'EMPLOYEE_DOCUMENT_UPLOADED',
  'PAYSLIP_UPLOADED',
  // MUT-1435 (epic MUT-1400): an issued document emailed to a customer. Metered, no cap in v1.
  'DOCUMENT_SENT_EMAIL',
  // MUT-1436: an issued document sent by SMS. Counted on DOC_SMS, a hard cap per plan.
  'DOCUMENT_SENT_SMS',
  // MUT-1647: a payer's first AI-read refusal in a window; its unique entity key makes the next one a duplicate, which
  // is how `ai_read_limit_reached` goes out once per payer per window. Metered nowhere, never capped.
  'AI_LIMIT_HIT',
] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

/**
 * The capped monthly meters (MUT-731/733 read them). Businesses and partners are stock counts, read live (§2.5).
 * MUT-1013: AI_READS, always hard-capped, never lifted by the over-cap gift (caps.ts `hardCapOf`).
 */
export const USAGE_METERS = ['DOCUMENTS', 'SCANS', 'AI_READS', 'EMAIL_RECEIPTS', 'ACCT_MESSAGES', 'DOC_SMS'] as const;
export type UsageMeter = (typeof USAGE_METERS)[number];
/**
 * MUT-1013: the meters the plan's usage lines and the over-cap gift know (AI reads are never gifted). MUT-1072: nor are
 * emailed receipts (Basel 2026-12-02: a hard cap; over it the email is held, never refused or gifted). MUT-981: nor are
 * accountant messages (a hard cap: messages go to other people, so the cap is also an abuse limit). The meter's name
 * is short because usage_counters.meter is 16 characters.
 */
export type PlanUsageMeter = Exclude<UsageMeter, 'AI_READS' | 'EMAIL_RECEIPTS' | 'ACCT_MESSAGES' | 'DOC_SMS'>;

/** How the action reached the server. */
export const USAGE_DOORS = ['PORTAL', 'PHONE', 'MCP', 'MALAFAT', 'OPERATOR', 'JOB', 'DEVICE'] as const;
export type UsageDoor = (typeof USAGE_DOORS)[number];

/** The payer's plan when the action happened. `starter` is MUT-731's; `none` = nothing covers the payer. */
/** MUT-1724: `accountant` is the Accountant plan on the subscriber's own businesses (the accountant limits row). */
export const USAGE_PLANS = ['starter', 'solo', 'business', 'firm', 'accountant', 'freelancer', 'malafat', 'none'] as const;
export type UsagePlan = (typeof USAGE_PLANS)[number];

const DOC_TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'] as const;
/**
 * MUT-1975 (D-B3): recorded, never metered (a quote). MUT-2143 first listed the delivery note here too; Basel
 * (2026-12-18, "it should count as a document just like any other document") took it out: it is metered and capped
 * like an invoice or a receipt (ADR-639 amendment).
 */
export const UNMETERED_DOC_DETAILS: readonly string[] = ['QUOTE'];

/** Each kind's `detail` codes; null = the kind carries no detail. */
export const DETAIL_VOCABULARY: Readonly<Record<UsageKind, readonly string[] | null>> = {
  DOCUMENT_ISSUED: DOC_TYPES,
  // MUT-791: a bank or card statement read counts as one scan. MUT-507: so does each invoice-inbox item. MUT-1478: and each cheque photo read.
  SCAN: ['LIBRARY', 'EXPENSE', 'STATEMENT', 'INVOICE', 'CHEQUE'],
  EXTERNAL_INVOICE_READ: null,
  ALLOCATION_REQUESTED: ['AUTOMATIC', 'MANUAL'],
  PROFILE_CREATED: null,
  PARTNER_ADDED: null,
  PARTNER_REMOVED: null,
  RECORDS_EXPORTED: null,
  PERIOD_DOWNLOAD: null,
  UNIFORM_FILE: null,
  MCP_TOOL_CALL: null,
  MAIL_SENT: null,
  // MUT-1013: FILL = an AI read for empty fields; RECHECK = one for a low-confidence total (it may fill too).
  // MUT-1361: STATEMENT = one statement's rows, read once (ADR-536).
  AI_READ: ['FILL', 'RECHECK', 'STATEMENT'],
  AI_CATEGORY: null,
  // MUT-1072: MANUAL = forwarded by the person; AUTO = a Gmail filter forward (MUT-1088).
  EMAIL_RECEIPT: ['MANUAL', 'AUTO'],
  ACCOUNTANT_MESSAGE: null,
  ACCOUNTANT_MESSAGE_TEST: null,
  // MUT-992: who uploaded: the owner, the accountant, or the employee through an upload link (MUT-993).
  EMPLOYEE_DOCUMENT_UPLOADED: ['OWNER', 'ACCOUNTANT', 'LINK'],
  // MUT-994/997: one payslip, or one of a bulk upload.
  PAYSLIP_UPLOADED: ['SINGLE', 'BULK'],
  DOCUMENT_SENT_EMAIL: null,
  DOCUMENT_SENT_SMS: null,
  AI_LIMIT_HIT: ['WEEK', 'MONTH'],
};

/** Throws on a detail outside the kind's vocabulary (a programming error, never a person's input). */
export function assertDetail(kind: UsageKind, detail: string | null): void {
  const vocabulary = DETAIL_VOCABULARY[kind];
  if (detail === null) return;
  if (!vocabulary?.includes(detail)) throw new Error(`usage ${kind}: detail ${JSON.stringify(detail)} is not in its vocabulary`);
}

/**
 * The counter a kind moves. Basel (2026-11-25, brief §11a): every issued document type counts toward `DOCUMENTS`;
 * MUT-731's cap check, not the meter, lets a receipt for a payment on an already-issued document through.
 * MUT-1975 (D-B3, ADR-627): a quote is recorded (detail QUOTE) and never metered, so it never counts toward any cap.
 * MUT-2143 (ADR-639, amended 2026-12-18): a delivery note counts like any other document (a goods business issues one per load).
 */
export function meterOf(kind: UsageKind, detail: string | null = null): UsageMeter | null {
  if (kind === 'DOCUMENT_ISSUED') return detail !== null && UNMETERED_DOC_DETAILS.includes(detail) ? null : 'DOCUMENTS';
  if (kind === 'SCAN') return 'SCANS';
  if (kind === 'AI_READ') return 'AI_READS';
  if (kind === 'EMAIL_RECEIPT') return 'EMAIL_RECEIPTS';
  if (kind === 'ACCOUNTANT_MESSAGE') return 'ACCT_MESSAGES';
  if (kind === 'DOCUMENT_SENT_SMS') return 'DOC_SMS';
  return null;
}

/** The parts of a principal the door is read from (structural, so this module imports nothing). */
export type DoorPrincipal =
  | { kind: 'session'; sessionKind: 'cookie' | 'device' | null; delegated: boolean }
  | { kind: 'apiKey' }
  /** MUT-1176: a partner app's paired device. */
  | { kind: 'device' }
  | { kind: 'agent' }
  | { kind: 'operator' }
  | { kind: 'job' };

export function doorOf(principal: DoorPrincipal): UsageDoor {
  switch (principal.kind) {
    case 'session':
      // MUT-593: a delegated call is Malafat acting as the person.
      if (principal.delegated) return 'MALAFAT';
      return principal.sessionKind === 'device' ? 'PHONE' : 'PORTAL';
    case 'apiKey':
      return 'MALAFAT';
    case 'device':
      return 'DEVICE';
    case 'agent':
      return 'MCP';
    case 'operator':
      return 'OPERATOR';
    case 'job':
      return 'JOB';
  }
}
