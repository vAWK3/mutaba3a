import { createHash, randomUUID } from 'node:crypto';
import { isSupportedCurrency, SUPPORTED_CURRENCIES, type Currency } from '../money.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { hasScope } from '../auth/scopes.js';
import { MAX_ATTACHMENT_BYTES } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { statementStorageKey, type StatementReader } from '../bank-statements/job.js';
import { STATEMENT_RETENTION_MS, statementThumbnailKey } from '../bank-statements/retention.js';
import type { RenderInWorker } from '../receipts/thumbnails/sandbox.js';
import { serializeRowOutcome, statementRows } from '../bank-statements/records.js';
import { rowKeyHash, suggest, type RowResult } from '../bank-statements/suggest.js';
import { applyAi } from '../bank-statements/ai.js';
import { loadProfileContext } from '../bank-statements/context.js';
import { decideAgentRows, storedTargetOf } from '../bank-statements/agent-review.js';
import type { AgentReviewPush } from '../bank-statements/agent-push.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { moveLibraryReceipt, receiptAudit } from '../expenses/receipts-compose.js';
import { planConfirm, statementMonthOf, type ConfirmPlan, type LinkedReceipt } from '../bank-statements/confirm.js';
import { loadStatementSchedule, StatementScheduleItemSchema } from '../bank-statements/schedule-load.js';
import { claimKeyFor, IDEMPOTENCY_HEADER, idempotent } from '../idempotency.js';
import type { Logger } from '../logger.js';
import type { StatementReading } from '../bank-statements/types.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ifMatch } from '../if-match.js';
import { malafatBlocksMoney } from '../personal-profile.js';
import type { SuggestedProfile } from '../expenses/profile-suggestion.js';
import { onlyElsewhere } from '../bank-statements/other-profiles.js';
import { aliasOf, loadPersonHistory, type PersonHistory } from '../bank-statements/person-history.js';
import { profilePicks } from '../bank-statements/profile-picks.js';
import { registrationKey } from '../vendors/keys.js';
import { writableExpenseProfiles } from '../expenses/writable-profiles.js';
import { giftDetail, nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { ApiError } from '../errors.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import { MCP_CAPTURE_SOURCE, STATEMENT_CAPTURE_SOURCE } from '../repositories/ports.js';
import type { AuditEventInput, BankStatementReadRecord, PaymentAccountSummary, LedgerStore, StatementChoiceChange, StatementChoiceRecord, StatementConfirmCounts, StatementConfirmMade, StatementRowPayment, UsageStamp, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, PaymentAccountKindSchema, PaymentAccountSummarySchema } from '../schemas.js';
import { checkedBankCode, checkedLabel, checkedTail, statementAccountKind } from '../payment-accounts/rules.js';
import { UniqueViolation } from '../repositories/memory.js';
import { paymentAccountSummaryOf } from '../serializers.js';
import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { resetsOn, usageMonthOf } from '../usage/month.js';
import { requestUsage } from '../usage/request.js';
import { invoiceFileType } from './external-invoices.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { IfMatchHeaderSchema } from '../schemas.js';

/**
 * MUT-791 (epic MUT-790): a bank or card statement, read into its transactions.
 *
 *   POST   /v1/bank-statements/reads            the raw PDF or photo (at most 10 MB); 202 with the read, reading in the background
 *   GET    /v1/bank-statements/reads/{readId}   status, pages read so far, and once DONE the rows and the rows it couldn't read
 *   PUT    /v1/bank-statements/reads/{readId}/choices   MUT-792: the person's per-row choices (If-Match on `version`)
 *   POST   /v1/bank-statements/reads/{readId}/confirm        MUT-1135: write the rows to the books, one transaction (Idempotency-Key)
 *   POST   /v1/bank-statements/reads/{readId}/confirm/undo   MUT-1135: take back exactly what Confirm wrote, while untouched
 *   GET    /v1/bank-statements/reads/{readId}/file       MUT-1495: a short-lived signed link to the statement's file
 *   GET    /v1/bank-statements/reads/{readId}/thumbnail  MUT-1495: the same for its first page as a small image
 *   DELETE /v1/bank-statements/reads/{readId}   the read, its file and thumbnail, now, in any state (ADR-510)
 *   POST   /jobs/v1/bank-statements/read        Cloud Tasks: read the next two pages; no body: the sweep (Scheduler)
 *
 * MUT-792 suggests and stores the person's choices; MUT-1135's Confirm writes them to the books. Signed in only (hosted, outside
 * PORTAL_ROUTES: the signed-out portal has no OCR service). The same file sent again to the same profile is the same
 * read. One read counts as one scan on the plan's monthly scans (Basel, 2026-11-29). An unconfirmed read and its file
 * are deleted after 7 days; a confirmed one is kept until the person deletes it (ADR-510). Statement text and the file are
 * never logged: errors carry fixed codes.
 */
export const STATEMENT_READ_JOB_PATH = '/jobs/v1/bank-statements/read';

export interface BankStatementRouteOptions {
  storage: AttachmentStorage | null;
  reader: StatementReader;
  /** Null: no audience or invoker is configured; the job route answers 503 JOBS_NOT_CONFIGURED. */
  verifier: ReadJobVerifier | null;
  /** Ids and a code only, never the file or its text. */
  logger?: Logger;
  /** MUT-1495: renders a statement's first page as a thumbnail (the receipts' worker sandbox). Null or absent: no thumbnails. */
  render?: RenderInWorker | null;
  /**
   * MUT-1391 (AGENT_REVIEWS): an agent's review is read, chosen, confirmed, undone and deleted here by its sender, whatever
   * profile the request is on. Null or absent: off, their ids answer 404. Expiry does not depend on it.
   */
  agentReviews?: { events: ServerEvents; push: AgentReviewPush } | null;
}

/** MUT-1495: how long a signed link to a statement's file or thumbnail lives. */
export const STATEMENT_FILE_URL_TTL_SECONDS = 300;

/** MUT-1135: what Confirm answers: counts only, never an amount or a description (the no-totals rule). */
const ConfirmCountsSchema = z
  .object({
    addedExpense: z.number().int(),
    addedIncome: z.number().int(),
    linked: z.number().int().openapi({ description: 'Rows linked to an entry: an expense already there, or a To-review receipt approved as the row’s expense (MUT-1831), or, for money in, a payment already recorded (MUT-2558).' }),
    linkedReceipts: z.number().int().optional().openapi({ description: 'MUT-1831: of `linked`, the rows whose To-review receipt was approved as their expense. Absent: none. Since 1.414.0-mut1831.' }),
    skipped: z.number().int().openapi({ description: 'Every row skipped, duplicates included.' }),
    duplicates: z.number().int().openapi({ description: 'Rows skipped because an earlier statement already took them.' }),
    profiles: z
      .array(z.object({ profileId: z.string().uuid(), addedExpense: z.number().int(), addedIncome: z.number().int(), linked: z.number().int(), skipped: z.number().int() }).openapi('StatementProfileCounts'))
      .optional()
      .openapi({ description: 'MUT-1358: the same counts per profile, present only when a row went to a profile other than the upload’s. Since 1.380.0-mut1358.' }),
  })
  .openapi('StatementConfirmCounts');

const ConfirmResultSchema = z
  .object({
    readId: z.string().uuid(),
    confirmId: z.string().uuid(),
    status: z.literal('CONFIRMED'),
    statementMonth: z.string().openapi({ description: 'YYYY-MM of the statement (Needs receipt groups by it).' }),
    counts: ConfirmCountsSchema,
  })
  .openapi('StatementConfirmResult');

/** MUT-1135: a Confirm's request, as stored on it: a retry of the same request (after a 5xx released the key) is told from another. */
function confirmRequestKey(c: Context<AppEnv>): string | null {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  return key ? createHash('sha256').update(`${claimKeyFor(c.get('auth'), key)}\nstatement-confirm`).digest('hex') : null;
}

const MoneySchema = z.object({ amountMinor: z.string().regex(/^\d+$/), currency: z.enum(SUPPORTED_CURRENCIES) });

const CHOICES = ['EXPENSE', 'INCOME', 'LINK', 'SKIP'] as const;
const EntryLinkSchema = z
  .object({
    kind: z.enum(['expense', 'receipt', 'payment']).openapi({ description: 'expense: an expense already there. receipt (MUT-1831, since 1.414.0-mut1831): a To-review receipt; Confirm approves it as the row’s expense and Undo puts it back To review. payment (MUT-2558, since 1.590.0-mut2558), money in only: a payment already recorded; Confirm marks it and writes no income. On money in, `expense` is read as `payment` (apps published before it).' }),
    id: z.string().uuid(),
  });

const SuggestionSchema = z
  .object({
    choice: z.enum(CHOICES),
    reason: z.enum(['dup', 'cardTotal', 'own', 'sign', 'refund', 'malafat', 'match', 'choose']).nullable().openapi({
      description: 'Why, when the suggestion is not the plain Expense (money out) or Income (money in). dup: already taken from an earlier statement. cardTotal: the card’s monthly payment. own: a transfer between your accounts. sign: money in or out is not readable. refund: money back for an expense. malafat: income comes from Malafat. match: the same purchase as an entry, or money in already recorded as a payment. choose (MUT-2558, since 1.590.0-mut2558): SKIP until the person says which of `matches` the money in is, or that it is new income.',
    }),
    categoryId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    link: EntryLinkSchema.optional(),
    statementMonth: z.string().optional().openapi({ description: 'For `dup`: YYYY-MM of the statement the row was taken from.' }),
    probable: z.literal(true).optional().openapi({ description: 'MUT-2558, for `dup`: another confirmed statement has a row of the same day, amount, currency and direction, printed differently. Ask the person. Absent: the same row. Since 1.590.0-mut2558.' }),
    refundOf: z.object({ kind: z.literal('expense'), id: z.string().uuid() }).optional().openapi({ description: 'MUT-2558, for `refund`: the expense the money came back for (listed in `matches`). Absent: no one expense fits; ask the person. Since 1.590.0-mut2558.' }),
    vendor: z.string().optional().openapi({ description: 'MUT-1361 (ADR-536): the vendor’s clean name, read by AI from the bank text; Confirm writes it as the expense’s vendor unless the person wrote their own text. Since 1.412.0-mut1361.' }),
    ai: z.array(z.enum(['vendor', 'category', 'link'])).optional().openapi({ description: 'MUT-1361 (ADR-536): the fields of this suggestion AI chose (show them marked for checking). Absent: none. Since 1.412.0-mut1361.' }),
  })
  .openapi('StatementSuggestion');

const RowMatchSchema = z
  .object({
    kind: z.enum(['expense', 'receipt', 'payment']).openapi({ description: 'receipt (MUT-1831, since 1.414.0-mut1831): a To-review receipt, its date and vendor as read. payment (MUT-2558, since 1.590.0-mut2558): a recorded payment, `vendor` its client. On money in only payments can be linked; an expense there is the one a refund may be for.' }),
    id: z.string().uuid(),
    score: z.number(),
    daysApart: z.number().int(),
    reasons: z.array(z.enum(['currency', 'amount', 'date', 'vendor'])),
    vendorMatch: z.enum(['similar', 'different', 'unknown']),
    occurredOn: z.string().openapi({ format: 'date' }),
    vendor: z.string().nullable(),
    sameNumber: z.object({ kind: z.string(), value: z.string() }).optional().openapi({ description: 'Since 1.685.0-mut2764: the number the line’s receipt and the entry both carry, with its kind (INVOICE, RECEIPT, CREDIT_NOTE, ORDER, PAYMENT, DOCUMENT).' }),
  })
  .openapi('StatementRowMatch');

const SuggestedProfileSchema = z
  .object({
    id: z.string().uuid(),
    reason: z.enum(['alreadyIn', 'sameNumber', 'monthly', 'card', 'last']).openapi({ description: 'alreadyIn: the purchase is already in that profile. sameNumber: the number in the bank’s text is on a document there. monthly: the same charge each month. card: this card’s charges from this vendor. last: the vendor’s last charges.' }),
    count: z.number().int().nullable().openapi({ description: 'The earlier charges behind monthly, card and last.' }),
    number: z.string().nullable().openapi({ description: 'The number behind sameNumber.' }),
    sure: z.boolean(),
  })
  .openapi('StatementSuggestedProfile');

const StatementChoiceSchema = z
  .object({
    choice: z.enum(CHOICES).nullable().openapi({ description: 'Null: only the row’s profile was chosen (`targetProfileId`); the suggestion for that profile decides.' }),
    categoryId: z.string().uuid().nullable(),
    customerId: z.string().uuid().nullable(),
    link: EntryLinkSchema.nullable(),
    description: z.string().nullable(),
    occurredOn: z.string().nullable().openapi({ format: 'date' }),
    sign: z.enum(['IN', 'OUT']).nullable(),
    targetProfileId: z.string().uuid().nullable().openapi({ description: 'MUT-1358: the profile the row goes to; null: the upload’s. Since 1.380.0-mut1358.' }),
    updatedAt: z.string().datetime(),
  })
  .openapi('StatementChoice');

/** What MUT-792 adds to every row, decided or not. */
const RowDecisionSchema = {
  suggestion: SuggestionSchema,
  matches: z.array(RowMatchSchema).openapi({ description: 'Entries that look like the same purchase (MUT-437’s matcher): expenses first, then To-review receipts no earlier row was given (MUT-1831), best first, at most 5. Money in (MUT-2558): the payments it may already be, left out when another row was linked to them; on a refund, the expenses it may be for first.' }),
  choice: StatementChoiceSchema.nullable().openapi({ description: 'What the person chose; it wins over the suggestion. Null: they have not.' }),
  payment: z
    .object({
      id: z.string().uuid(),
      linked: z.boolean().openapi({ description: 'True: recorded before, and the row was linked to it. False: Confirm recorded it.' }),
      receivedOn: z.string().openapi({ format: 'date' }),
      customerName: z.string().nullable(),
      reversed: z.boolean().openapi({ description: 'Deleted or reversed since, with nothing in its place.' }),
    })
    .openapi('StatementRowPayment')
    .nullable()
    .optional()
    .openapi({ description: 'MUT-2558, a CONFIRMED statement’s money in only: the payment the row is, as it stands now (a corrected one is its replacement). Null: the row is no payment. Absent: not confirmed, or the caller can’t read payments. Since 1.590.0-mut2558.' }),
  suggestedProfileId: z.string().uuid().nullable().openapi({
    description: 'MUT-1358 (ADR-503): another of the person’s profiles where they write expenses, when this row’s vendor was filed only there (their own history; no AI). Null: no suggestion, or only one profile to write in. Since 1.380.0-mut1358. On an agent’s review (MUT-1391): the profile suggested when the line was sent, whichever it is.',
  }),
  suggestedProfile: SuggestedProfileSchema.optional().openapi({ description: 'MUT-2768: `suggestedProfileId` with why. Since 1.687.0-mut2768.' }),
  profileId: z.string().uuid().nullable().optional().openapi({
    description: 'MUT-1391, an agent’s review (`source` `agent`): the profile the row goes to now, chosen or suggested, or where the same purchase already is. Null: the person must choose one (`targetProfileId` on the choice) or skip the row before Confirm. Since 1.553.0-mut1391. On an uploaded statement, since 1.687.0-mut2768, present only on a row with no choice that is already in another profile: Confirm links it there.',
  }),
};

const UndecidedRowSchema = z
  .object({
    page: z.number().int(),
    date: z.string().openapi({ format: 'date' }),
    description: z.string(),
    amountMinor: z.string().regex(/^\d+$/).openapi({ description: 'Unsigned, in minor units of `currency`: the reader could not tell money in from money out.' }),
    currency: z.enum(SUPPORTED_CURRENCIES),
    rowKey: z.string(),
    ...RowDecisionSchema,
  })
  .openapi('StatementUndecidedRow');

const StatementTransactionSchema = z
  .object({
    page: z.number().int(),
    date: z.string().openapi({ format: 'date' }),
    description: z.string(),
    category: z.string().nullable(),
    amountMinor: z.string().regex(/^-?\d+$/).openapi({ description: 'Signed, in minor units of `currency`: negative is money out, positive money in.' }),
    currency: z.enum(SUPPORTED_CURRENCIES),
    original: MoneySchema.nullable().openapi({ description: 'What was spent before it was charged: a purchase in another currency, or an instalment purchase’s full price.' }),
    installment: z.object({ number: z.number().int(), of: z.number().int() }).nullable(),
    balanceMinor: z.string().regex(/^-?\d+$/).nullable(),
    receiptId: z.string().uuid().nullable().optional().openapi({ description: 'MUT-1391, an agent’s review only: the To-review receipt that came with the line; Confirm attaches it to the row’s expense. Since 1.553.0-mut1391.' }),
    note: z.string().nullable().optional().openapi({ description: 'MUT-1391, an agent’s review only: what the agent wrote beside the vendor; Confirm keeps it as the entry’s note.' }),
    rowKey: z.string().openapi({ description: 'The same for the same row when the same statement is uploaded again (MUT-792 dedupes on it).' }),
    ...RowDecisionSchema,
  })
  .openapi('StatementTransaction');

const UnreadableRowSchema = z
  .object({
    page: z.number().int(),
    text: z.string().openapi({ description: 'The row as printed, for the person to type in.' }),
    reason: z.enum(['date_unreadable', 'amount_unreadable', 'currency_unknown', 'sign_unknown', 'low_confidence']).openapi({ description: '`sign_unknown` only on a result stored before MUT-792: since then such a row is in `undecided`.' }),
  })
  .openapi('StatementUnreadableRow');

/** MUT-1495 (ADR-510 d5): what the archive shows, kept when the read finishes. */
const StatementSummaryFields = {
  periodFrom: z.string().nullable().openapi({ format: 'date', description: 'The first transaction date, once DONE. Since 1.379.0-mut1495.' }),
  periodTo: z.string().nullable().openapi({ format: 'date', description: 'The last transaction date, once DONE.' }),
  total: z.string().regex(/^-?\d+$/).nullable().openapi({ description: 'The signed sum of the rows in `currency`, in minor units (negative: net money out); rows in another currency are not in it. Null until DONE or with no rows.' }),
  currency: z.enum(SUPPORTED_CURRENCIES).nullable().openapi({ description: 'The currency `total` is in.' }),
  hasFile: z.boolean().openapi({ description: 'The original file is stored (GET …/file). False once deleted, and for a statement confirmed before 1.379.0-mut1495 (its file went at Confirm).' }),
};

const StatementReadSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['PENDING', 'DONE', 'FAILED', 'REVIEW', 'CONFIRMED']).openapi({ description: 'REVIEW: a choice was saved. CONFIRMED: written to the books (MUT-1135).' }),
    source: z.enum(['upload', 'agent']).openapi({ description: 'MUT-1391: `upload` = a file the person uploaded. `agent` = lines their connected agent sent (MCP): no file, only its sender finds it, on any of their profiles; it is in To review (`claude:<id>`), never in this list. Since 1.553.0-mut1391.' }),
    version: z.number().int().openapi({ description: 'Send it in If-Match with PUT …/choices.' }),
    failReason: z.string().nullable(),
    pagesTotal: z.number().int().nullable(),
    pagesDone: z.number().int(),
    expiresAt: z.string().datetime().nullable().openapi({ description: 'When an unconfirmed read and its file are deleted. Null once CONFIRMED: kept until deleted (ADR-510). Undo sets it again.' }),
    createdAt: z.string().datetime(),
    ...StatementSummaryFields,
    reading: z
      .object({
        kind: z.enum(['card', 'bank', 'unknown']),
        accountTail: z.string().nullable().openapi({ description: 'The last four digits of the card or account; never more.' }),
        statementDate: z.string().nullable(),
        currency: z.enum(SUPPORTED_CURRENCIES).nullable(),
        transactions: z.array(StatementTransactionSchema),
        unreadable: z.array(UnreadableRowSchema),
        undecided: z.array(UndecidedRowSchema).openapi({ description: 'MUT-792: rows whose date and amount were read but whose sign was not (amends ADR-362 d5). Suggested SKIP `sign`; a choice must carry `sign` to become an Expense or an Income.' }),
        checks: z.array(z.object({ page: z.number().int(), printedMinor: z.string(), readMinor: z.string(), matches: z.boolean(), currency: z.enum(SUPPORTED_CURRENCIES).optional().openapi({ description: 'MUT-1391: the total’s currency when it is not the reading’s own.' }) })).openapi({
          description: 'Each section total the statement prints, against the rows read in it. A mismatch means a row was missed or misread.',
        }),
      })
      .nullable(),
    targets: z.array(z.object({ id: z.string().uuid(), name: z.string() }).openapi('StatementTarget')).openapi({
      description: 'MUT-1358: the profiles a row may go to: this one and the others where the person writes expenses. Show the picker only with 2 or more. Since 1.380.0-mut1358.',
    }),
    paymentAccountId: z.string().uuid().nullable().openapi({ description: 'MUT-1472: the card or bank account this statement is from: linked when the read finished (a live account of the reading’s kind with its last 4 digits), or by PATCH. Since 1.337.0-mut1472.' }),
    paymentAccount: PaymentAccountSummarySchema.nullable().openapi({ description: 'MUT-1472: that account (archived ones too). Since 1.337.0-mut1472.' }),
    accountSuggestion: z
      .object({
        kind: PaymentAccountKindSchema.nullable().openapi({ description: 'The reading’s kind as an account kind; null when the kind was not read.' }),
        tail: z.string().nullable().openapi({ description: 'The last 4 digits the statement prints; null when none were read (ask which card or account).' }),
      })
      .nullable()
      .openapi({ description: 'MUT-1472: set once read while no account is linked: what to offer (link one with PATCH { paymentAccountId }, or add it with PATCH { createAccount }). Null when linked or not read yet. Since 1.337.0-mut1472.' }),
  })
  .openapi('StatementRead');

/** MUT-1472: which card or bank account a statement is from. */
const UpdateStatementReadRequestSchema = z
  .object({
    paymentAccountId: z.string().uuid().nullable().optional().openapi({ description: 'Link an account of the profile (null unlinks). Its kind must be the reading’s (422 ACCOUNT_KIND_MISMATCH).' }),
    createAccount: z
      .object({
        kind: PaymentAccountKindSchema.optional().openapi({ description: 'Defaults to the reading’s kind (422 ACCOUNT_KIND_REQUIRED when it was not read).' }),
        tail: z.string().max(64).optional().openapi({ description: 'Defaults to the last 4 digits the statement prints (required when none were read).' }),
        label: z.string().max(200).nullable().optional(),
        bankCode: z.string().max(8).nullable().optional(),
      })
      .strict()
      .optional()
      .openapi({ description: 'Add the account from the suggestion and link it, in one call (owners and bookkeepers). A live account of that kind and tail is linked instead of a second one.' }),
  })
  .strict()
  .refine((b) => (b.paymentAccountId !== undefined) !== (b.createAccount !== undefined), { message: 'Send paymentAccountId or createAccount' })
  .openapi('UpdateStatementReadRequest');

const StatementListItemSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['PENDING', 'DONE', 'FAILED', 'REVIEW', 'CONFIRMED']),
    failReason: z.string().nullable(),
    pagesTotal: z.number().int().nullable(),
    pagesDone: z.number().int(),
    kind: z.enum(['card', 'bank', 'unknown']).nullable(),
    accountTail: z.string().nullable(),
    statementDate: z.string().nullable(),
    rows: z.number().int().nullable().openapi({ description: 'Rows to review (read and undecided), once the read is DONE.' }),
    paymentAccountId: z.string().uuid().nullable().openapi({ description: 'MUT-1472: the card or bank account it is from (resolve with GET /v1/payment-accounts). Since 1.337.0-mut1472.' }),
    expiresAt: z.string().datetime().nullable().openapi({ description: 'Null once CONFIRMED: kept until deleted (ADR-510).' }),
    createdAt: z.string().datetime(),
    ...StatementSummaryFields,
  })
  .openapi('StatementListItem');
const StatementListSchema = z.object({ items: z.array(StatementListItemSchema) }).openapi('StatementList');
const LIST_MAX = 50;

const ChoiceItemSchema = z
  .object({
    rowKey: z.string().min(1).max(64),
    choice: z.enum(CHOICES).nullable().optional().openapi({ description: 'Null puts the row back on its suggestion. Absent: only `targetProfileId` (MUT-1358): the row goes to that profile and its suggestion there decides.' }),
    targetProfileId: z.string().uuid().optional().openapi({ description: 'MUT-1358 (ADR-504): send the row to another profile where the person writes expenses (an owned, co-owned or bookkept one); 422 TARGET_NOT_ALLOWED otherwise. Absent or the upload’s own profile: the upload’s. The category, client and link of the choice are checked against that profile. Since 1.380.0-mut1358.' }),
    categoryId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    linkTo: EntryLinkSchema.optional(),
    description: z.string().trim().min(1).max(200).optional(),
    occurredOn: z.string().openapi({ format: 'date' }).optional(),
    sign: z.enum(['IN', 'OUT']).optional().openapi({ description: 'Only for a row in `undecided`: money in or out.' }),
  })
  .strict();

const ChoicesRequestSchema = z.object({ choices: z.array(ChoiceItemSchema).min(1).max(2000) }).strict().openapi('StatementChoicesRequest');

const UploadQuerySchema = z.object({ paymentAccountId: z.string().uuid().optional() });
const ReadIdParamSchema = z.object({ readId: z.string().uuid() });
const ReadJobRequestSchema = z.object({ readId: z.string().uuid() }).openapi('StatementReadJobRequest');
const ReadJobResultSchema = z
  .object({
    status: z.enum(['window', 'done', 'failed', 'busy', 'none', 'retry', 'swept']),
    enqueued: z.number().int().optional(),
    failed: z.number().int().optional(),
    expired: z.number().int().optional(),
    enqueueErrors: z.number().int().optional(),
  })
  .openapi('StatementReadJobResult');

/** MUT-2550: a confirmed statement's rows, each with what Confirm did and the record it became. */
const StatementRowRecordSchema = z
  .object({ kind: z.enum(['expense', 'income']), id: z.string().uuid(), profileId: z.string().uuid(), date: z.string(), name: z.string().nullable(), amountMinor: z.string(), currency: z.enum(SUPPORTED_CURRENCIES) })
  .openapi('StatementRowRecord');
const StatementRowsSchema = z
  .object({
    rows: z.array(
      z.object({ rowKey: z.string(), date: z.string(), description: z.string(), amountMinor: z.string(), currency: z.enum(SUPPORTED_CURRENCIES), outcome: z.enum(['expense', 'income', 'link', 'skip']).nullable(), record: StatementRowRecordSchema.nullable() }),
    ),
  })
  .openapi('StatementRows');

const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const errorOf = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const binary = { schema: z.string().openapi({ format: 'binary' }) };
const FILE_BODY = { required: true as const, content: { 'application/pdf': binary, 'image/jpeg': binary, 'image/png': binary } };

/** What the person chose, as the API returns it. */
function serializeChoice(c: StatementChoiceRecord) {
  return {
    choice: c.choice,
    categoryId: c.categoryId,
    customerId: c.customerId,
    link: c.link,
    description: c.description,
    occurredOn: c.occurredOn,
    sign: c.sign,
    targetProfileId: c.targetProfileId ?? null,
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** MUT-1495: the summary fields the list and the read both carry. */
function summaryOf(r: BankStatementReadRecord) {
  const currency: Currency | null =
    r.summaryCurrency && isSupportedCurrency(r.summaryCurrency) ? r.summaryCurrency : null;
  return { periodFrom: r.periodFrom ?? null, periodTo: r.periodTo ?? null, total: currency ? (r.totalMinor ?? null) : null, currency, hasFile: r.storageKey !== null };
}

/** The read without its rows' decisions: a read still reading, or failed (`reading` null). */
export function serializeStatementRead(r: BankStatementReadRecord, reading: ReturnType<typeof decorate> | null = null, account: PaymentAccountSummary | null = null, targets: ReadonlyArray<{ id: string; name: string }> = []) {
  const linked = r.paymentAccountId ?? null;
  return {
    id: r.id,
    status: r.status,
    source: r.source ?? ('upload' as const),
    version: r.version,
    failReason: r.failReason,
    pagesTotal: r.pagesTotal,
    pagesDone: r.pagesDone,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    ...summaryOf(r),
    reading,
    targets: targets.map((t) => ({ id: t.id, name: t.name })),
    paymentAccountId: linked,
    paymentAccount: linked ? account : null,
    // MUT-1472: what to offer while no account is linked (Basel's rule 5: no digits read → ask which).
    accountSuggestion: !linked && r.result && r.source !== 'agent' ? { kind: statementAccountKind(r.result.kind), tail: r.result.accountTail } : null,
  };
}

/** Each row with its suggestion, its matches and the person's choice; `undecided` always present. */
function decorate(reading: StatementReading, results: ReadonlyMap<string, RowResult>, choices: ReadonlyMap<string, StatementChoiceRecord>, suggestedProfiles: ReadonlyMap<string, SuggestedProfile | string> = new Map(), profileOf?: ReadonlyMap<string, string | null>, payments?: ReadonlyMap<string, StatementRowPayment>, foundIn?: ReadonlyMap<string, string>) {
  const decision = (rowKey: string, moneyOut: boolean) => {
    const payment = payments?.get(rowKeyHash(rowKey));
    const result = results.get(rowKey)!;
    const choice = choices.get(rowKey);
    const suggested = suggestedProfiles.get(rowKey);
    // An agent's review stored before MUT-2768 has the profile alone, no reason.
    const why = typeof suggested === 'object' ? { suggestedProfile: suggested } : {};
    const found = foundIn?.get(rowKey);
    return { suggestion: result.suggestion, matches: result.matches, choice: choice ? serializeChoice(choice) : null, suggestedProfileId: (typeof suggested === 'string' ? suggested : suggested?.id) ?? null, ...why, ...(profileOf ? { profileId: profileOf.get(rowKey) ?? null } : found ? { profileId: found } : {}), ...(payments && !moneyOut ? { payment: payment ? { id: payment.paymentId, linked: payment.linked, receivedOn: payment.receivedOn, customerName: payment.customerName, reversed: payment.reversed } : null } : {}) };
  };
  return {
    ...reading,
    transactions: reading.transactions.map((t) => ({ ...t, ...decision(t.rowKey, t.amountMinor.startsWith('-')) })),
    undecided: (reading.undecided ?? []).map((u) => ({ ...u, ...decision(u.rowKey, false) })),
  };
}

function scanLimit(stamp: UsageStamp, now: Date, canUpgrade: boolean, used: number, cap: number): ApiError {
  return planLimitError({ limit: 'scans', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade, used, cap, resetsOn: resetsOn(usageMonthOf(now)), ...giftDetail(stamp) });
}

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The statement read job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

/** A row's money, unsigned. */
interface RowMoney {
  amountMinor: bigint;
  currency: string;
}

export function bankStatementRoutes(store: LedgerStore, options: BankStatementRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const storage = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment');
    return options.storage;
  };

  app.use(
    '/v1/bank-statements/reads',
    bodyLimit({
      maxSize: MAX_ATTACHMENT_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A statement file is at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );
  app.use(STATEMENT_READ_JOB_PATH, oidcAuth(options.verifier));

  /** MUT-792: a firm's SUBMITTER has no statements at all (the list also refuses their create and delete). */
  function assertStatementRole(c: Context<AppEnv>): void {
    const { firmRole } = sessionAuth(c);
    if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'bank-statements' });
  }

  /**
   * MUT-1391: the read a request names: the profile's uploaded statement, else the person's own agent review (from any of
   * their profiles). `home` is the profile it is stored in; `agentOf` the sender, passed to every write on it. A delegated
   * call (Malafat acting as the person) never reaches an agent's review: only the person confirms what their agent sent.
   */
  async function findRead(c: Context<AppEnv>, readId: string): Promise<{ read: BankStatementReadRecord; home: Organization; agentOf?: string }> {
    const { organization, user, via } = sessionAuth(c);
    const uploaded = await store.bankStatementReads.get(organization.id, readId);
    if (uploaded) return { read: uploaded, home: organization };
    const sent = options.agentReviews && !via ? await store.bankStatementReads.getAgentReview(user.id, readId) : null;
    const home = sent ? await store.organizations.getById(sent.organizationId) : null;
    if (!sent || !home || (sent.expiresAt !== null && sent.expiresAt <= c.get('now')())) throw new ApiError('NOT_FOUND', 'No such statement read');
    return { read: sent, home, agentOf: user.id };
  }

  /** The read as the API returns it: once its rows exist, each with its suggestion, matches and the person's choice. */
  async function present(c: Context<AppEnv>, record: BankStatementReadRecord) {
    const reading = record.result;
    const linked = record.paymentAccountId ? await store.paymentAccounts.getById(record.organizationId, record.paymentAccountId) : null;
    const account = linked ? paymentAccountSummaryOf(linked) : null;
    if (!reading || (record.status !== 'DONE' && record.status !== 'REVIEW' && record.status !== 'CONFIRMED')) return serializeStatementRead(record, null, account, (await targetsOf(c)).targets);
    const { results, choices, suggestedProfiles, targets, profileOf, foundIn } = await decisions(c, record, reading);
    return serializeStatementRead(record, decorate(reading, results, choices, suggestedProfiles, profileOf, await rowPayments(c, record, targets), foundIn), account, targets);
  }

  /** MUT-2558: whether the caller's role, and a linked app's own scopes, read payments here: without it no payment is suggested, linked or shown. */
  const readsPayments = (c: Context<AppEnv>) => {
    const { scopes, device } = sessionAuth(c);
    return hasScope(scopes, 'payments:read') && (!device || hasScope(device.scopes, 'payments:read'));
  };

  /** MUT-2558: on a confirmed statement, the payment each money-in row is, in the profiles this person can open from here. */
  async function rowPayments(c: Context<AppEnv>, record: BankStatementReadRecord, targets: readonly Organization[]): Promise<ReadonlyMap<string, StatementRowPayment> | undefined> {
    if (record.status !== 'CONFIRMED' || !record.confirmId || !readsPayments(c)) return undefined;
    const rows = await store.bankStatementReads.confirmPayments([...new Set([sessionAuth(c).organization.id, ...targets.map((o) => o.id)])], record.confirmId);
    return new Map(rows.map((r) => [r.rowKeySha256, r] as const));
  }

  /**
   * MUT-1358 (ADR-504): where a row of this statement may go: the upload's profile and the other profiles where the
   * person writes expenses (owned, co-owned or bookkept; never a read-only book, a firm submitter's, a Malafat firm).
   */
  async function targetsOf(c: Context<AppEnv>): Promise<{ targets: Organization[]; writableIds: string[] }> {
    const { organization, user } = sessionAuth(c);
    const writable = await writableExpenseProfiles(store, user);
    return { targets: [organization, ...writable.filter((o) => o.id !== organization.id)], writableIds: writable.map((o) => o.id) };
  }

  /**
   * What one profile's records say about a set of rows: the suggestions of MUT-792, computed against that profile, then
   * the stored AI answer where the rules left a gap (MUT-1361, ADR-536: only ids of this profile, rules win).
   */
  async function suggestIn(c: Context<AppEnv>, profile: Organization, record: BankStatementReadRecord, reading: StatementReading, choices: ReadonlyMap<string, StatementChoiceRecord>, history: PersonHistory | null) {
    const context = await loadProfileContext(store, profile, record.id, reading, { canReadPayments: readsPayments(c), history });
    const found = suggest(await withAccountKind(record, reading), context.suggest, choices);
    const ai = record.aiSuggestions ?? null;
    return { transactions: applyAi(reading.transactions, found.transactions, ai, profile.id, context), undecided: found.undecided, outdated: found.outdated };
  }

  /** MUT-2558: a statement whose kind was not read is what the account the person linked it to is (a card's money in is never income). */
  async function withAccountKind(record: BankStatementReadRecord, reading: StatementReading): Promise<StatementReading> {
    if (reading.kind !== 'unknown' || !record.paymentAccountId) return reading;
    const account = await store.paymentAccounts.getById(record.organizationId, record.paymentAccountId);
    return account ? { ...reading, kind: account.kind === 'CARD' ? 'card' : 'bank' } : reading;
  }

  /**
   * Each row's suggestion (with its matches) and the person's stored choice. A row is worked out against the profile
   * it goes to (MUT-1358): the person's choice of profile, else the upload's. A stored target the person may no longer
   * write to is read against the upload's profile and listed in `invalidTargets` (Confirm refuses it).
   */
  async function decisions(c: Context<AppEnv>, record: BankStatementReadRecord, reading: StatementReading): Promise<{
    results: ReadonlyMap<string, RowResult>;
    choices: ReadonlyMap<string, StatementChoiceRecord>;
    suggestedProfiles: ReadonlyMap<string, SuggestedProfile | string>;
    targets: Organization[];
    invalidTargets: string[];
    /** MUT-2768: an uploaded statement's rows found already in another profile, and which. */
    foundIn?: ReadonlyMap<string, string>;
    /** MUT-1391: an agent's review only. */
    profileOf?: ReadonlyMap<string, string | null>;
  }> {
    if (record.source === 'agent') return agentDecisions(c, record, reading);
    const { organization, user } = sessionAuth(c);
    const [stored, { targets, writableIds }] = await Promise.all([store.bankStatementReads.choices(record.id), targetsOf(c)]);
    const choices = new Map(stored.map((x) => [x.rowKey, x] as const));
    const allowed = new Map(targets.map((o) => [o.id, o] as const));
    const invalidTargets: string[] = [];
    const targetOf = (rowKey: string): string => {
      const target = choices.get(rowKey)?.targetProfileId;
      if (!target || target === organization.id) return organization.id;
      if (allowed.has(target)) return target;
      invalidTargets.push(rowKey);
      return organization.id;
    };
    const groups = new Map<string, StatementReading>();
    const groupOf = (profileId: string) => groups.get(profileId) ?? groups.set(profileId, { ...reading, transactions: [], undecided: [] }).get(profileId)!;
    for (const t of reading.transactions) groupOf(targetOf(t.rowKey)).transactions.push(t);
    for (const u of reading.undecided ?? []) groupOf(targetOf(u.rowKey)).undecided!.push(u);
    if (groups.size === 0) groupOf(organization.id);
    // MUT-2768: the person's own names and history. A read that fails still opens the statement, without them.
    const history = await loadPersonHistory(store, user.id, writableIds, c.get('now')()).catch(() => null);
    const byKey = new Map<string, RowResult>();
    for (const [profileId, sub] of groups) {
      const found = await suggestIn(c, allowed.get(profileId)!, record, sub, choices, history);
      for (const r of [...found.transactions, ...found.undecided]) byKey.set(r.rowKey, r);
      // MUT-2558: Income chosen before a payment that fits was recorded: the row is back on its suggestion (its profile stays).
      for (const rowKey of found.outdated) {
        const old = choices.get(rowKey)!;
        choices.delete(rowKey);
        if (old.targetProfileId) choices.set(rowKey, { ...old, choice: null, customerId: null, description: null, occurredOn: null, sign: null });
      }
    }
    const { suggestedProfiles, foundIn } = await elsewhere(c, record, reading, { byKey, choices, targets, writableIds, history });
    return { results: byKey as ReadonlyMap<string, RowResult>, choices, suggestedProfiles, targets, invalidTargets, foundIn };
  }

  /**
   * MUT-2768 (ADR-825): where else a row of an uploaded statement belongs. A row the person has not touched that is
   * already in one other profile is linked there (`byKey` takes that answer); then each row's profile, with why. Money
   * out only, and only with another profile to write in.
   */
  async function elsewhere(
    c: Context<AppEnv>,
    record: BankStatementReadRecord,
    reading: StatementReading,
    input: { byKey: Map<string, RowResult>; choices: ReadonlyMap<string, StatementChoiceRecord>; targets: readonly Organization[]; writableIds: readonly string[]; history: PersonHistory | null },
  ): Promise<{ suggestedProfiles: ReadonlyMap<string, SuggestedProfile>; foundIn: ReadonlyMap<string, string> }> {
    const { byKey, choices, targets, writableIds, history } = input;
    const { organization } = sessionAuth(c);
    const suggestedProfiles = new Map<string, SuggestedProfile>();
    const foundIn = new Map<string, string>();
    if (targets.length < 2 || writableIds.length === 0) return { suggestedProfiles, foundIn };
    const out = reading.transactions.filter((t) => t.amountMinor.startsWith('-'));
    const before = new Map<string, RowResult>();
    const open = record.status === 'CONFIRMED' ? [] : out.filter((t) => !choices.has(t.rowKey) && byKey.get(t.rowKey)?.suggestion.choice === 'EXPENSE');
    const others = targets.filter((o) => o.id !== organization.id && writableIds.includes(o.id));
    if (open.length > 0 && others.length > 0) {
      const only = { ...reading, transactions: open, undecided: [] };
      const profiles = await Promise.all(others.map(async (o) => ({ id: o.id, context: (await loadProfileContext(store, o, record.id, only, { history })).suggest })));
      const keyOf = (text: string | null) => history?.vendorOf(text).vendorKey ?? '';
      for (const [rowKey, found] of onlyElsewhere(only, open, profiles, (row, vendor) => keyOf(vendor) !== '' && keyOf(vendor) === keyOf(row.description))) {
        before.set(rowKey, byKey.get(rowKey)!);
        byKey.set(rowKey, found.result);
        foundIn.set(rowKey, found.profileId);
        suggestedProfiles.set(rowKey, { id: found.profileId, reason: 'alreadyIn', count: null, number: null, sure: true });
      }
    }
    if (!history) return { suggestedProfiles, foundIn };
    const rows = out.filter((r) => ['EXPENSE', 'LINK'].includes(byKey.get(r.rowKey)?.suggestion.choice ?? ''));
    const cardTail = (await withAccountKind(record, reading)).kind === 'card' ? reading.accountTail : null;
    const lines = rows.map((r) => {
      const suggestion = byKey.get(r.rowKey)!.suggestion;
      return { key: r.rowKey, text: r.description, aiName: suggestion.ai?.includes('vendor') ? (suggestion.vendor ?? null) : null, date: r.date, amountMinor: -BigInt(r.amountMinor), currency: r.currency, cardTail, alreadyIn: foundIn.get(r.rowKey) ?? null };
    });
    const registrationOf = async (profileId: string) => registrationKey((await store.issuing.getIssuer(profileId))?.vatId);
    // MUT-2768: a failed read leaves the statement without profile suggestions.
    const picks = await profilePicks(store, writableIds, lines, history, { registrationOf }).catch(() => null);
    if (!picks) return { suggestedProfiles, foundIn };
    for (const line of lines) {
      const pick = picks.get(line.key);
      // Two facts that name different profiles say nothing: the row stays as the upload's profile reads it.
      if (line.alreadyIn && pick?.id !== line.alreadyIn) {
        byKey.set(line.key, before.get(line.key)!);
        foundIn.delete(line.key);
        suggestedProfiles.delete(line.key);
      } else if (pick && pick.id !== organization.id) suggestedProfiles.set(line.key, pick);
    }
    return { suggestedProfiles, foundIn };
  }

  /** MUT-1391: the same for an agent's review: its rows go only to profiles the person writes expenses in, or wait for one. */
  async function agentDecisions(c: Context<AppEnv>, record: BankStatementReadRecord, reading: StatementReading) {
    const { user } = sessionAuth(c);
    const [stored, targets] = await Promise.all([store.bankStatementReads.choices(record.id), writableExpenseProfiles(store, user)]);
    const choices: ReadonlyMap<string, StatementChoiceRecord> = new Map(stored.map((x) => [x.rowKey, x] as const));
    const history = await loadPersonHistory(store, user.id, targets.map((o) => o.id), c.get('now')()).catch(() => null);
    const { results, profileOf } = await decideAgentRows(store, { userId: user.id, readId: record.id, reading, choices, targets, history });
    const suggestedProfiles: ReadonlyMap<string, SuggestedProfile | string> = new Map(reading.transactions.flatMap((t) => (t.suggestedProfileId ? [[t.rowKey, t.suggestedProfile ?? t.suggestedProfileId] as const] : [])));
    return { results, choices, suggestedProfiles, targets, invalidTargets: [], profileOf };
  }

  function audit(c: Context<AppEnv>, action: string, readId: string, home: Pick<Organization, 'id'> = sessionAuth(c).organization) {
    const { user } = sessionAuth(c);
    // Ids and counts only: nothing the statement says.
    return store.audit.append({ organizationId: home.id, actorType: 'USER', actorId: user.id, action, entityType: 'bank_statement_read', entityId: readId, requestId: c.get('requestId') });
  }

  /** One scan on the payer's monthly meter, refused at a hard cap (Starter's). Checked before the file is stored. */
  async function assertScanRoom(c: Context<AppEnv>, stamp: UsageStamp, now: Date): Promise<number | null> {
    const cap = hardCapOf(stamp.plan, 'SCANS', stamp.caps, stamp.limits);
    if (cap === null) return null;
    const used = (await store.usage.countersFor(stamp.subjectKey, [usageMonthOf(now)])).find((x) => x.meter === 'SCANS')?.count ?? 0;
    if (used >= cap) throw scanLimit(stamp, now, c.get('planCheckout') ?? false, used, cap);
    return cap;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/schedule',
      tags: ['Bank statements'],
      summary: 'When each card’s or bank account’s statement is expected, and whether it is in (MUT-2088)',
      description:
        'One row per live account of the profile (archived ones are absent). `expectedDay` (1 to 28) is the person’s chosen day (`CHOSEN`, set with PATCH /v1/payment-accounts/{id} `statementDay`), else the median of the first upload days of their newest 6 months with a confirmed statement, once there are at least two different months (`LEARNED`), else day 1 (`DEFAULT`). ' +
        '`state`: ADDED (this month’s is in), TO_CONFIRM (uploaded, waiting for Confirm; `readId` names it), DUE, or LATE (more than 5 days past the expected day). An account that never had a statement is DUE, never late. ' +
        'Order: LATE, TO_CONFIRM, DUE, ADDED, then `dueOn`, then creation. Dates only, never an amount. 404 where statements are off; 403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.463.0-mut2088.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: json('The schedule', z.object({ accounts: z.array(StatementScheduleItemSchema) }).openapi('StatementSchedule')), ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { organization } = sessionAuth(c);
      c.header('Cache-Control', 'private, no-store');
      return c.json({ accounts: await loadStatementSchedule(store, organization, c.get('now')()) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bank-statements/reads',
      tags: ['Bank statements'],
      summary: 'Upload a bank or card statement to be read into its transactions (MUT-791)',
      description:
        'The raw PDF or photo (at most 10 MB, at most 20 pages). Answers 202 with the read; poll GET …/reads/{readId} until DONE or FAILED. ' +
        'The same file sent again to the same profile answers 200 with the read already there, unchanged. One read counts as one scan (409 PLAN_LIMIT at the plan’s cap). ' +
        'Optional query `paymentAccountId` (MUT-2180): the live card or bank account the person pressed Add on. The digits the statement prints win; the account is used only when the statement prints none and is of the same kind. An unknown, archived or another profile’s account answers 422 on `paymentAccountId` before anything is stored or counted. Since 1.466.0-mut2180. ' +
        'Nothing is saved as an income or an expense. Until it is confirmed, the read and its file are deleted after 7 days; once confirmed they are kept until you delete them.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: FILE_BODY, query: UploadQuerySchema },
      responses: {
        200: json('The same file was already being read, or read', StatementReadSchema),
        202: json('Reading', StatementReadSchema),
        409: errorOf('PLAN_LIMIT'),
        413: errorOf('PAYLOAD_TOO_LARGE'),
        503: errorOf('ATTACHMENTS_NOT_CONFIGURED'),
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const files = storage();
      const now = c.get('now')();
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 'The file is too large');
      const mimeType = invoiceFileType(bytes);
      if (!mimeType) throw new ApiError('VALIDATION_FAILED', 'A statement is a PDF, a JPEG or a PNG', { field: 'body', reason: 'STATEMENT_FILE_TYPE' });
      const pressedAccountId = c.req.valid('query').paymentAccountId ?? null;
      if (pressedAccountId) {
        const pressed = await store.paymentAccounts.getById(organization.id, pressedAccountId);
        if (!pressed) throw new ApiError('VALIDATION_FAILED', 'No such card or bank account on this profile', { field: 'paymentAccountId', reason: 'PAYMENT_ACCOUNT_NOT_FOUND' });
        if (pressed.archivedAt !== null) throw new ApiError('VALIDATION_FAILED', 'That card or bank account was removed', { field: 'paymentAccountId', reason: 'ACCOUNT_ARCHIVED' });
      }
      const fileSha256 = createHash('sha256').update(bytes).digest('hex');
      const stamp = await requestUsage(store, c, organization)();
      const cap = await assertScanRoom(c, stamp, now);

      const id = randomUUID();
      const key = statementStorageKey(organization.id, id);
      await files.write(key, bytes, mimeType);
      const created = await store.bankStatementReads
        .create({ id, organizationId: organization.id, uploadedByUserId: user.id, storageKey: key, fileSha256, mimeType, sizeBytes: bytes.length, expiresAt: new Date(now.getTime() + STATEMENT_RETENTION_MS), at: now, paymentAccountId: pressedAccountId })
        .catch(async (error: unknown) => {
          await files.remove(key).catch(() => undefined);
          throw error;
        });
      if (created.kind === 'exists') {
        // The same statement again: its read, not a second one (and not a second scan).
        await files.remove(key);
        // MUT-792 (ADR-362 d6): the same read, with the choices already made.
        return c.json(await present(c, created.record), 200);
      }
      const metered = await store.usage.record(usageEvent(stamp, { kind: 'SCAN', detail: 'STATEMENT', entityKey: `statement:${id}`, organizationId: organization.id }, now), cap);
      if (metered.kind === 'cap_reached') {
        // Another upload took the last scan meanwhile: this one is undone.
        await store.bankStatementReads.remove(organization.id, id);
        await files.remove(key).catch(() => undefined);
        throw scanLimit(stamp, now, c.get('planCheckout') ?? false, metered.used, metered.cap);
      }
      await audit(c, 'bank_statement.uploaded', id);
      await options.reader.requested(created.record);
      return c.json(await present(c, created.record), 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads',
      tags: ['Bank statements'],
      summary: 'The profile’s stored statement reads, newest first (MUT-793)',
      description: 'At most 50, each with its status and, once read, its kind, account tail and row count. An unconfirmed read is stored for 7 days; a confirmed one until it is deleted (ADR-510). Each carries its period, total, currency and whether its file is stored (MUT-1495). 403 ROLE_NOT_PERMITTED for a firm’s submitter.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: json('The reads', StatementListSchema), ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      assertStatementRole(c);
      const now = c.get('now')();
      const reads = (await store.bankStatementReads.listFor(organization.id, LIST_MAX)).filter((r) => r.expiresAt === null || r.expiresAt > now);
      return c.json(
        {
          items: reads.map((r) => ({
            id: r.id,
            status: r.status,
            failReason: r.failReason,
            pagesTotal: r.pagesTotal,
            pagesDone: r.pagesDone,
            kind: r.result?.kind ?? null,
            accountTail: r.result?.accountTail ?? null,
            statementDate: r.result?.statementDate ?? null,
            rows: r.result ? r.result.transactions.length + (r.result.undecided?.length ?? 0) : null,
            paymentAccountId: r.paymentAccountId ?? null,
            expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
            ...summaryOf(r),
          })),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads/{readId}',
      tags: ['Bank statements'],
      summary: 'A statement read: its progress, and once DONE its rows with suggestions, matches and choices (MUT-791, MUT-792)',
      description:
        'MUT-792: each row carries `suggestion` (what to do and why), `matches` (entries that look like the same purchase, best first) and `choice` ' +
        '(what the person chose; it wins). Rows whose sign could not be read are in `undecided`. Nothing is written by reading. 403 ROLE_NOT_PERMITTED for a firm’s submitter.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 200: json('The read', StatementReadSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { read, agentOf } = await findRead(c, c.req.valid('param').readId);
      // MUT-1391: opened on any device: its push is not needed any more.
      if (agentOf && !read.openedAt) await store.bankStatementReads.markAgentReviewOpened(agentOf, read.id, c.get('now')());
      return c.json(await present(c, read), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads/{readId}/rows',
      tags: ['Bank statements'],
      summary: 'A confirmed statement’s rows and the record each became (MUT-2550)',
      description:
        'Every row, oldest first: `outcome` is what Confirm did (null when nothing is stored for it) and `record` the expense or income it became or was linked to, ' +
        'null for a skipped row, a record since deleted, an income when the caller may not read payments, and a profile the caller no longer writes expenses in (the upload’s is always read). 409 STATEMENT_NOT_CONFIRMED before Confirm. 403 ROLE_NOT_PERMITTED for a firm’s submitter.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 200: json('The rows', StatementRowsSchema), ...conflictResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { read, home, agentOf } = await findRead(c, c.req.valid('param').readId);
      if (read.status !== 'CONFIRMED' || !read.result) throw new ApiError('CONFLICT', 'This statement is not confirmed', { reason: 'STATEMENT_NOT_CONFIRMED' });
      const [stored, { writableIds }] = await Promise.all([store.bankStatementReads.choices(read.id), targetsOf(c)]);
      const rows = await statementRows(store, {
        uploadProfileId: home.id,
        reading: read.result,
        choices: new Map(stored.map((x) => [x.rowKey, x] as const)),
        // The upload's own profile was checked by findRead (an accountant reads it); others need the person's write.
        readableProfileIds: new Set([...(agentOf ? [] : [home.id]), ...writableIds]),
        canReadPayments: readsPayments(c),
      });
      return c.json({ rows: rows.map(serializeRowOutcome) }, 200);
    },
  );

  const invalid = (field: string, reason: string, message: string) => new ApiError('VALIDATION_FAILED', message, { field, reason });

  /**
   * MUT-1472 (ADR-482): which card or bank account the statement is from: link one, or add the suggested one and link
   * it. Refused once confirmed (its rows are already written).
   */
  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/bank-statements/reads/{readId}',
      tags: ['Bank statements'],
      summary: 'Say which card or bank account a statement is from (MUT-1472)',
      description:
        '`paymentAccountId` links one of the profile’s accounts (null unlinks); its kind must be the reading’s (422 ACCOUNT_KIND_MISMATCH). ' +
        '`createAccount` adds the account from `accountSuggestion` (the kind and last 4 digits default to the reading’s) and links it; a live account of that kind and tail is linked instead. ' +
        'Confirm then writes the expense rows paid by CARD (a card statement) or BANK (a bank statement) with this account. 409 CONFLICT ALREADY_CONFIRMED after Confirm. ' +
        '403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant. Since 1.337.0-mut1472.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReadIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateStatementReadRequestSchema } } } },
      responses: { 200: json('The read', StatementReadSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { organization, user } = sessionAuth(c);
      const readId = c.req.valid('param').readId;
      const body = c.req.valid('json');
      const read = await store.bankStatementReads.get(organization.id, readId);
      if (!read) throw new ApiError('NOT_FOUND', 'No such statement read');
      if (read.status === 'CONFIRMED') throw new ApiError('CONFLICT', 'The statement is already written to the books', { reason: 'ALREADY_CONFIRMED' });
      const readKind = read.result ? statementAccountKind(read.result.kind) : null;
      const now = c.get('now')();
      let accountId: string | null;
      if (body.createAccount) {
        const kind = body.createAccount.kind ?? readKind;
        if (!kind) throw invalid('createAccount.kind', 'ACCOUNT_KIND_REQUIRED', 'Say whether it is a card or a bank account');
        if (readKind && kind !== readKind) throw invalid('createAccount.kind', 'ACCOUNT_KIND_MISMATCH', 'The statement is from another kind of account');
        const tail = checkedTail(body.createAccount.tail ?? read.result?.accountTail ?? '');
        const label = checkedLabel(body.createAccount.label);
        const bankCode = checkedBankCode(kind, body.createAccount.bankCode);
        const twin = await store.paymentAccounts.findByTail(organization.id, kind, tail);
        if (twin && (twin.bankCode ?? null) === bankCode) {
          accountId = twin.id;
        } else {
          const isDefault = (await store.paymentAccounts.defaultFor(organization.id, kind)) === null;
          let created;
          try {
            created = await store.paymentAccounts.create({ organizationId: organization.id, kind, tail, label, bankCode, currency: read.result?.currency ?? null, isDefault, createdByUserId: user.id }, now);
          } catch (err) {
            if (err instanceof UniqueViolation) throw new ApiError('CONFLICT', 'This profile already has that card or bank account', { reason: 'DUPLICATE_ACCOUNT' });
            throw err;
          }
          await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment_account.created', entityType: 'payment_account', entityId: created.id, metadata: { kind, version: created.version, isDefault, from: 'statement' }, requestId: c.get('requestId') });
          accountId = created.id;
        }
      } else if (body.paymentAccountId) {
        const account = await store.paymentAccounts.getById(organization.id, body.paymentAccountId);
        if (!account) throw invalid('paymentAccountId', 'PAYMENT_ACCOUNT_NOT_FOUND', 'No such card or bank account on this profile');
        if (account.archivedAt !== null) throw invalid('paymentAccountId', 'ACCOUNT_ARCHIVED', 'That card or bank account was removed');
        if (readKind && account.kind !== readKind) throw invalid('paymentAccountId', 'ACCOUNT_KIND_MISMATCH', 'The statement is from another kind of account');
        accountId = account.id;
      } else {
        accountId = null;
      }
      const updated = await store.bankStatementReads.setPaymentAccount(organization.id, readId, accountId, now);
      if (!updated) throw new ApiError('NOT_FOUND', 'No such statement read');
      await audit(c, 'bank_statement.account_set', readId);
      return c.json(await present(c, updated), 200);
    },
  );

  /** The entry a LINK names, checked on the profile the row goes to. */
  async function checkedLink(c: Context<AppEnv>, item: z.infer<typeof ChoiceItemSchema>, direction: 1 | -1 | null, organization: Organization, row: RowMoney): Promise<StatementChoiceRecord['link']> {
    if (item.choice !== 'LINK' || !item.linkTo) return null;
    if (direction === 1) {
      if (item.linkTo.kind === 'receipt') throw invalid('choice', 'CHOICE_NOT_ALLOWED', 'Money in is linked to a payment');
      if (malafatBlocksMoney(organization)) throw invalid('choice', 'INCOME_NOT_ALLOWED', 'Income on this profile comes from Malafat');
      // MUT-2558: `expense` too: the phone apps published before payments could be linked send every match so.
      const payment = readsPayments(c) ? await store.payments.getById(organization.id, item.linkTo.id) : null;
      const same = payment && payment.status === 'POSTED' && payment.currency === row.currency && payment.amountMinor - (payment.withheldMinor ?? 0n) === row.amountMinor;
      if (!same) throw invalid('linkTo', 'LINK_TARGET_NOT_FOUND', 'No such payment of this amount on this profile');
      if (payment.statementConfirmId || payment.statementLinkConfirmId) throw invalid('linkTo', 'LINK_TAKEN', 'The payment is already on a statement');
      return { kind: 'payment', id: payment.id };
    }
    if (item.linkTo.kind === 'payment') throw invalid('choice', 'CHOICE_NOT_ALLOWED', 'Only money in can be linked to a payment');
    if (item.linkTo.kind === 'expense') {
      const expense = await store.expenses.getById(organization.id, item.linkTo.id);
      if (!expense) throw invalid('linkTo', 'LINK_TARGET_NOT_FOUND', 'No such expense on this profile');
    } else {
      // MUT-1831: a To-review receipt of the row's profile that can become an expense (never a credit note).
      const receipt = await store.expenseReceipts.getById(organization.id, item.linkTo.id);
      if (!receipt || receipt.status !== 'READY' || receipt.filingStatus !== 'TO_REVIEW' || receipt.documentKind === 'CREDIT_NOTE') {
        throw invalid('linkTo', 'LINK_TARGET_NOT_FOUND', 'No such receipt To review on this profile');
      }
    }
    return item.linkTo;
  }

  /** MUT-2558: one payment is one row's: a batch that would leave two rows of the statement on the same one is refused. */
  function assertOneRowPerPayment(stored: readonly StatementChoiceRecord[], changes: readonly StatementChoiceChange[]): void {
    const links = new Map(stored.map((x) => [x.rowKey, x.link] as const));
    for (const change of changes) links.set(change.rowKey, change.value?.link ?? null);
    const ids = [...links.values()].flatMap((l) => (l?.kind === 'payment' ? [l.id] : []));
    if (new Set(ids).size !== ids.length) throw invalid('linkTo', 'LINK_TAKEN', 'Another row is already linked to that payment');
  }

  /** MUT-792: one item of a batch checked against the read's rows and the profile's records; the change to store. */
  async function checkedChange(
    c: Context<AppEnv>,
    item: z.infer<typeof ChoiceItemSchema>,
    rows: ReadonlyMap<string, RowMoney & { direction: 1 | -1 | null; suggestedProfileId?: string | null }>,
    targets: ReadonlyMap<string, Organization>,
    fromAgent = false,
  ): Promise<StatementChoiceChange> {
    const { organization: uploadProfile } = sessionAuth(c);
    const row = rows.get(item.rowKey);
    if (!row) throw invalid('rowKey', 'ROW_UNKNOWN', 'No such row on this statement');
    if (item.choice === null) {
      if (Object.keys(item).length > 2) throw invalid('choice', 'FIELD_NOT_ALLOWED', 'A cleared row carries nothing else');
      return { rowKey: item.rowKey, value: null };
    }
    // MUT-1358: the profile the row goes to (null: the upload's); everything below is checked against it.
    // MUT-1391: an agent's row has no upload profile: its own is always stored, and only a skipped row may have none.
    const targetProfileId = fromAgent ? storedTargetOf(row, item.targetProfileId ? { targetProfileId: item.targetProfileId } : undefined) : item.targetProfileId && item.targetProfileId !== uploadProfile.id ? item.targetProfileId : null;
    if (fromAgent && targetProfileId === null && item.choice !== 'SKIP') throw invalid('targetProfileId', 'TARGET_REQUIRED', 'Choose a profile for this row');
    const organization = targetProfileId ? targets.get(targetProfileId) : uploadProfile;
    if (!organization) throw invalid('targetProfileId', 'TARGET_NOT_ALLOWED', 'You do not write expenses in that profile');
    if (item.choice === undefined) {
      // Only a profile (and, for a row whose sign was not read, its sign): the suggestion for that profile decides.
      if (item.targetProfileId === undefined) throw invalid('choice', 'CHOICE_REQUIRED', 'Send a choice or a profile');
      const { rowKey: _rowKey, targetProfileId: _target, sign, ...extra } = item;
      void _rowKey;
      void _target;
      if (Object.keys(extra).length > 0) throw invalid(Object.keys(extra)[0]!, 'FIELD_NOT_ALLOWED', 'A profile alone carries nothing else');
      if (row.direction !== null && sign !== undefined) throw invalid('sign', 'SIGN_NOT_ALLOWED', 'Only a row whose sign was not read takes a sign');
      if (targetProfileId === null && sign === undefined) return { rowKey: item.rowKey, value: null };
      return { rowKey: item.rowKey, value: { choice: null, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: row.direction === null ? (sign ?? null) : null, targetProfileId } };
    }
    const choice = item.choice;
    // A row the reader could not sign takes its direction from the person; every other row has its own.
    if (row.direction !== null && item.sign !== undefined) throw invalid('sign', 'SIGN_NOT_ALLOWED', 'Only a row whose sign was not read takes a sign');
    const direction = row.direction ?? (item.sign === 'IN' ? 1 : item.sign === 'OUT' ? -1 : null);
    if (choice !== 'SKIP' && direction === null) throw invalid('sign', 'SIGN_REQUIRED', 'Money in or out is needed for this row');
    if (choice === 'SKIP' && item.sign !== undefined) throw invalid('sign', 'FIELD_NOT_ALLOWED', 'A skipped row has no sign');
    if (choice === 'INCOME' && direction !== 1) throw invalid('choice', 'CHOICE_NOT_ALLOWED', 'Only money in can be an income');
    if (choice === 'INCOME' && malafatBlocksMoney(organization)) throw invalid('choice', 'INCOME_NOT_ALLOWED', 'Income on this profile comes from Malafat');
    if (item.categoryId !== undefined && choice !== 'EXPENSE') throw invalid('categoryId', 'FIELD_NOT_ALLOWED', 'A category goes with an expense');
    if (item.customerId !== undefined && choice !== 'INCOME') throw invalid('customerId', 'FIELD_NOT_ALLOWED', 'A client goes with an income');
    if (item.linkTo !== undefined && choice !== 'LINK') throw invalid('linkTo', 'FIELD_NOT_ALLOWED', 'A link goes with the Link choice');
    if (choice === 'LINK' && item.linkTo === undefined) throw invalid('linkTo', 'LINK_REQUIRED', 'Say which entry');
    const link = await checkedLink(c, item, direction, organization, row);
    if ((item.description !== undefined || item.occurredOn !== undefined) && choice !== 'EXPENSE' && choice !== 'INCOME') {
      throw invalid(item.description !== undefined ? 'description' : 'occurredOn', 'FIELD_NOT_ALLOWED', 'A description and a date go with an expense or an income');
    }
    if (item.occurredOn !== undefined && !isIsoDate(item.occurredOn)) throw invalid('occurredOn', 'DATE_INVALID', 'Not a date');
    if (item.categoryId !== undefined) {
      const category = await store.expenseCategories.getById(organization.id, item.categoryId);
      if (!category || category.archivedAt !== null) throw invalid('categoryId', 'CATEGORY_NOT_FOUND', 'No such category on this profile');
    }
    if (item.customerId !== undefined) {
      const customer = await store.customers.getById(organization.id, item.customerId);
      if (!customer || customer.status !== 'ACTIVE') throw invalid('customerId', 'CUSTOMER_NOT_FOUND', 'No such client on this profile');
    }
    return {
      rowKey: item.rowKey,
      value: {
        choice,
        categoryId: item.categoryId ?? null,
        customerId: item.customerId ?? null,
        link,
        description: item.description ?? null,
        occurredOn: (item.occurredOn as IsoDate | undefined) ?? null,
        sign: row.direction === null ? (item.sign ?? null) : null,
        targetProfileId,
      },
    };
  }

  /**
   * MUT-2768: a row found already in another profile and sent back to the upload's is the person's choice: it is stored
   * (with nothing else), so it is not found again. For any other row, back to the upload's still clears.
   */
  async function keepSentBack(c: Context<AppEnv>, record: BankStatementReadRecord, reading: StatementReading, items: readonly z.infer<typeof ChoiceItemSchema>[], changes: StatementChoiceChange[]): Promise<void> {
    const upload = sessionAuth(c).organization.id;
    const back = items.flatMap((item, at) => (item.choice === undefined && item.targetProfileId === upload && changes[at]!.value === null ? [at] : []));
    if (back.length === 0) return;
    const { foundIn } = await decisions(c, record, reading);
    for (const at of back) {
      if (!foundIn?.has(changes[at]!.rowKey)) continue;
      changes[at] = { rowKey: changes[at]!.rowKey, value: { choice: null, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null, targetProfileId: null } };
    }
  }

  /** A batch that stores exactly what is stored already (a retry of one that went through). */
  function alreadyStored(changes: readonly StatementChoiceChange[], stored: readonly StatementChoiceRecord[]): boolean {
    const byKey = new Map(stored.map((x) => [x.rowKey, x] as const));
    return changes.every((change) => {
      const now = byKey.get(change.rowKey);
      if (change.value === null) return now === undefined;
      if (!now) return false;
      const { rowKey: _key, updatedAt: _at, ...rest } = now;
      void _key;
      void _at;
      return JSON.stringify(rest) === JSON.stringify(change.value);
    });
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/bank-statements/reads/{readId}/choices',
      tags: ['Bank statements'],
      summary: 'Save the person’s choices for rows of a statement read (MUT-792)',
      description:
        'A batch of `{rowKey, choice, categoryId?, customerId?, linkTo?, description?, occurredOn?, sign?}`; `choice: null` puts a row back on its suggestion. ' +
        'The read’s `version` goes in If-Match (409 VERSION_MISMATCH when it moved; the same batch sent again answers 200). Amount and currency are the bank’s and cannot be changed. ' +
        'A row whose sign was not read (`undecided`) needs `sign` to become an Expense or an Income. The first save moves DONE to REVIEW. Nothing is written to the books. ' +
        'A payment is linked to one row only (422 LINK_TAKEN). An Income chosen before a payment that fits the row was recorded no longer counts: the row comes back with no `choice` (MUT-2558). ' +
        '409 STATEMENT_NOT_READY while reading, failed or confirmed. 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant.',
      security: PERSON,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ReadIdParamSchema, headers: IfMatchHeaderSchema, body: { required: true, content: { 'application/json': { schema: ChoicesRequestSchema } } } },
      responses: { 200: json('The read with its choices', StatementReadSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { user } = sessionAuth(c);
      const readId = c.req.valid('param').readId;
      const expected = c.get('expectedVersion');
      const { read, home, agentOf } = await findRead(c, readId);
      if ((read.status !== 'DONE' && read.status !== 'REVIEW') || !read.result) throw new ApiError('CONFLICT', 'The statement is not open for choices', { reason: 'STATEMENT_NOT_READY' });
      const items = c.req.valid('json').choices;
      if (new Set(items.map((i) => i.rowKey)).size !== items.length) throw invalid('choices', 'ROW_REPEATED', 'A row appears twice in the batch');
      const rows = new Map<string, RowMoney & { direction: 1 | -1 | null; suggestedProfileId?: string | null }>([
        ...read.result.transactions.map((t) => [t.rowKey, { amountMinor: BigInt(t.amountMinor.replace(/^-/, '')), currency: t.currency, direction: t.amountMinor.startsWith('-') ? (-1 as const) : (1 as const), suggestedProfileId: t.suggestedProfileId ?? null }] as const),
        ...(read.result.undecided ?? []).map((u) => [u.rowKey, { amountMinor: BigInt(u.amountMinor), currency: u.currency, direction: null }] as const),
      ]);
      const changes: StatementChoiceChange[] = [];
      const targets = new Map((agentOf ? await writableExpenseProfiles(store, user) : (await targetsOf(c)).targets).map((o) => [o.id, o] as const));
      for (const item of items) changes.push(await checkedChange(c, item, rows, targets, agentOf !== undefined));
      if (!agentOf) await keepSentBack(c, read, read.result, items, changes);
      const moved = async (current: BankStatementReadRecord) => {
        if (alreadyStored(changes, await store.bankStatementReads.choices(readId))) return c.json(await present(c, current), 200);
        throw versionMismatch(current.version);
      };
      if (read.version !== expected) return moved(read);
      assertOneRowPerPayment(await store.bankStatementReads.choices(readId), changes);
      const saved = await store.bankStatementReads.saveChoices(home.id, readId, expected, changes, user.id, c.get('now')(), agentOf);
      if (saved.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such statement read');
      if (saved.kind === 'not_ready') throw new ApiError('CONFLICT', 'The statement is not open for choices', { reason: 'STATEMENT_NOT_READY' });
      if (saved.kind === 'stale') return moved(saved.record);
      await audit(c, 'bank_statement.choices_saved', readId, home);
      return c.json(await present(c, saved.record), 200);
    },
  );

  // ---- MUT-1135: Confirm and Undo ----------------------------------------------------------------------------------

  /** Audit rows: who did it and what it made, by id and count; nothing the statement says. */
  function confirmAudit(c: Context<AppEnv>, readId: string, made: StatementConfirmMade, counts: StatementConfirmCounts | null, organization: Pick<Organization, 'id'>, fromAgent: boolean): AuditEventInput[] {
    const { user } = sessionAuth(c);
    const captureSource = fromAgent ? MCP_CAPTURE_SOURCE : STATEMENT_CAPTURE_SOURCE;
    const base = { organizationId: organization.id, actorType: 'USER' as const, actorId: user.id, requestId: c.get('requestId') };
    // MUT-1358: an entry's own audit row is in the profile it went to; the Confirm's stays the upload's. Ids and counts only.
    const inProfile = (id: string) => ({ ...base, organizationId: made.profileOf?.[id] ?? organization.id });
    const ref = { confirmId: made.confirmId };
    if (counts) {
      // MUT-1391: a co-owner of the profile it is stored in may read its log: never which other profiles the rows went to.
      const { profiles, ...own } = counts;
      return [
        { ...base, action: 'bank_statement.confirmed', entityType: 'bank_statement_read', entityId: readId, metadata: fromAgent ? { ...ref, source: 'agent' } : { ...ref, ...own, ...(profiles ? { profiles } : {}), linkedExpenseIds: made.linkedExpenseIds, ...(made.linkedPaymentIds ? { linkedPaymentIds: made.linkedPaymentIds } : {}) } },
        ...made.expenseIds.map((id) => ({ ...inProfile(id), action: 'expense.created', entityType: 'expense', entityId: id, metadata: { ...ref, captureSource } })),
        // MUT-1831: a To-review receipt approved as a row's expense.
        ...(made.receiptIds ?? []).map((id) => ({ ...inProfile(id), action: 'expense_receipt.filed', entityType: 'expense_receipt', entityId: id, metadata: { ...ref, mode: 'statement' } })),
        ...made.paymentIds.map((id) => ({ ...inProfile(id), action: 'income.received', entityType: 'payment', entityId: id, metadata: { ...ref, origin: 'CAPTURE', captureSource } })),
      ];
    }
    return [
      { ...base, action: 'bank_statement.confirm_undone', entityType: 'bank_statement_read', entityId: readId, metadata: { ...ref, expenses: made.expenseIds.length, incomes: made.paymentIds.length, linked: made.linkedExpenseIds.length + (made.linkedPaymentIds?.length ?? 0) } },
      ...made.expenseIds.map((id) => ({ ...inProfile(id), action: 'expense.deleted', entityType: 'expense', entityId: id, metadata: { ...ref, reason: 'statement_undo' } })),
      ...made.paymentIds.map((id) => ({ ...inProfile(id), action: 'payment.reversed', entityType: 'payment', entityId: id, metadata: { ...ref, reason: 'statement_undo', allocationsUndone: 0 } })),
      ...(made.receiptIds ?? []).map((id) => ({ ...inProfile(id), action: 'expense_receipt.refiled', entityType: 'expense_receipt', entityId: id, metadata: { ...ref, toExpenseId: null, reason: 'statement_undo' } })),
    ];
  }

  /**
   * MUT-1831: the To-review receipts rows link to (as chosen, else as suggested), each read in its row's profile: its date
   * and vendor as read, and its AI category only while it is live there. One that is gone is left out; the store refuses it.
   */
  async function linkedReceipts(uploadProfileId: string, reading: StatementReading, results: ReadonlyMap<string, RowResult>, choices: ReadonlyMap<string, StatementChoiceRecord>, profileOf?: ReadonlyMap<string, string | null>) {
    const out = new Map<string, LinkedReceipt>();
    for (const row of [...reading.transactions, ...(reading.undecided ?? [])]) {
      const choice = choices.get(row.rowKey);
      const link = choice?.choice ? (choice.choice === 'LINK' ? choice.link : null) : results.get(row.rowKey)?.suggestion.link;
      if (link?.kind !== 'receipt' || out.has(link.id)) continue;
      const profileId = profileOf?.get(row.rowKey) ?? choice?.targetProfileId ?? uploadProfileId;
      const receipt = await store.expenseReceipts.getById(profileId, link.id);
      if (!receipt) continue;
      const read = receipt.suggested;
      const categoryId = read?.categoryId?.value ? await store.expenseCategories.getById(profileId, read.categoryId.value) : null;
      out.set(link.id, {
        occurredOn: read?.date?.value && isIsoDate(read.date.value) ? read.date.value : null,
        vendor: read?.vendorName?.value ?? null,
        categoryId: categoryId && categoryId.archivedAt === null ? categoryId.id : null,
      });
    }
    return out;
  }

  /** MUT-1391: the receipts that came with an agent's lines and still wait To review, by row, with the profile each is in now. */
  async function ownReceipts(reading: StatementReading, targets: readonly Organization[]): Promise<Map<string, { id: string; profile: Organization }>> {
    const out = new Map<string, { id: string; profile: Organization }>();
    for (const row of reading.transactions) {
      if (!row.receiptId) continue;
      for (const profile of targets) {
        const receipt = await store.expenseReceipts.getById(profile.id, row.receiptId);
        if (!receipt) continue;
        if (receipt.status === 'READY' && receipt.filingStatus === 'TO_REVIEW') out.set(row.rowKey, { id: receipt.id, profile });
        break;
      }
    }
    return out;
  }

  /**
   * MUT-1391: a receipt sits in the profile it was uploaded to; one whose line goes to another moves there first (MUT-503's
   * move, the file copied outside any transaction). If Confirm then refuses, it waits To review where its line is headed.
   */
  async function bringReceipts(c: Context<AppEnv>, plan: ConfirmPlan, own: ReadonlyMap<string, { id: string; profile: Organization }>, targets: readonly Organization[]): Promise<void> {
    const { user } = sessionAuth(c);
    const from = new Map([...own.values()].map((r) => [r.id, r.profile] as const));
    for (const entry of plan.entries) {
      if (entry.kind !== 'expense' || !entry.receipt || !entry.targetProfileId) continue;
      const profile = from.get(entry.receipt.id);
      if (!profile || profile.id === entry.targetProfileId || !targets.some((o) => o.id === entry.targetProfileId)) continue;
      await moveLibraryReceipt(
        { store, storage: storage(), urlTtlSeconds: STATEMENT_FILE_URL_TTL_SECONDS },
        { organization: profile, userId: user.id, requestId: c.get('requestId'), now: c.get('now')(), audit: receiptAudit(store, { organizationId: profile.id, userId: user.id, requestId: c.get('requestId') }) },
        entry.receipt.id,
        entry.targetProfileId,
        { billingGate: c.get('billingGate') === true, reportError: c.get('reportError') },
      );
    }
  }

  /** MUT-1391: `claude_review_confirmed`: how many rows reached the books, in how many profiles, and how many the person moved or skipped. */
  function reviewConfirmed(reading: StatementReading, results: ReadonlyMap<string, RowResult>, choices: ReadonlyMap<string, StatementChoiceRecord>, profileOf: ReadonlyMap<string, string | null>, counts: StatementConfirmCounts): void {
    const changed = reading.transactions.filter((t) => {
      const choice = choices.get(t.rowKey);
      if (!choice || !t.suggestedProfileId) return false;
      return profileOf.get(t.rowKey) !== t.suggestedProfileId || (choice.choice === 'SKIP' && results.get(t.rowKey)?.suggestion.choice !== 'SKIP');
    }).length;
    const profiles = (counts.profiles ?? []).filter((p) => p.addedExpense + p.addedIncome + p.linked > 0).length;
    options.agentReviews?.events.emit('claude_review_confirmed', { rows: counts.addedExpense + counts.addedIncome + counts.linked, profiles, changed_from_suggestion: changed });
  }

  /** The categories and clients the entries name are still this profile's (they may have gone since the choice). */
  async function assertStillOurs(c: Context<AppEnv>, refs: ConfirmPlan['refs']): Promise<void> {
    const { organization } = sessionAuth(c);
    // MUT-1358: each is checked against the profile its row goes to.
    for (const ref of refs) {
      const profileId = ref.profileId ?? organization.id;
      for (const id of ref.categoryIds) {
        if (!(await store.expenseCategories.getById(profileId, id))) throw invalid('categoryId', 'CATEGORY_NOT_FOUND', 'A category chosen is no longer on this profile');
      }
      for (const id of ref.customerIds) {
        if (!(await store.customers.getById(profileId, id))) throw invalid('customerId', 'CUSTOMER_NOT_FOUND', 'A client chosen is no longer on this profile');
      }
    }
  }

  /**
   * MUT-2768: what the person said about a vendor on the rows they confirmed: the expense they linked a row to, or the
   * name they typed. Theirs alone. The statement is written already, so a failure here is not the request's.
   */
  async function learnNames(c: Context<AppEnv>, reading: StatementReading, choices: ReadonlyMap<string, StatementChoiceRecord>, uploadProfileId: string): Promise<void> {
    const { user } = sessionAuth(c);
    try {
      for (const row of [...reading.transactions, ...(reading.undecided ?? [])]) {
        const choice = choices.get(row.rowKey);
        let alias = null;
        if (choice?.choice === 'EXPENSE') alias = aliasOf(row.description, choice.description, true);
        else if (choice?.choice === 'LINK' && choice.link?.kind === 'expense') alias = aliasOf(row.description, (await store.expenses.getById(choice.targetProfileId ?? uploadProfileId, choice.link.id))?.vendor, false);
        if (alias) await store.vendorAliases.learn(user.id, alias, c.get('now')());
      }
    } catch {
      // Nothing to say: the next rename or link teaches it again.
    }
  }

  /** A read already confirmed: the same request again (a retry after a 5xx) answers its counts; anything else is 409. */
  async function confirmedAlready(c: Context<AppEnv>, read: BankStatementReadRecord, requestKey: string | null) {
    const confirm = read.confirmId ? await store.bankStatementReads.confirmOf(read.organizationId, read.confirmId) : null;
    if (confirm && requestKey && confirm.requestKey === requestKey) {
      return c.json({ readId: read.id, confirmId: confirm.id, status: 'CONFIRMED' as const, statementMonth: confirm.statementMonth, counts: confirm.counts }, 200);
    }
    throw new ApiError('CONFLICT', 'This statement is already confirmed', { reason: 'ALREADY_CONFIRMED' });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bank-statements/reads/{readId}/confirm',
      tags: ['Bank statements'],
      summary: 'Write a reviewed statement to the books, in one transaction (MUT-1135)',
      description:
        'Every row as chosen (else as suggested): EXPENSE and INCOME rows become entries made from the statement (`captureSource` `statement`), each in its own currency and amount, never converted; ' +
        'LINK rows mark the chosen expense, or for money in the payment already recorded (MUT-2558: no income is written and nothing about the payment changes; one row per payment), and attach nothing; SKIP rows write nothing but their row key. An agent’s review (`source` `agent`, MUT-1391) writes each row to its own profile with `captureSource` `mcp` and its receipt attached; 422 TARGET_REQUIRED while a row has no profile, and only the person themself confirms it. Every row’s key is stored hashed, so next month’s statement flags it as a duplicate. ' +
        'A failure anywhere writes nothing. The read, its rows and its file are then kept until you delete them (ADR-510; the file used to go at Confirm), and Undo can still bring the review back. Answers counts only. ' +
        'Needs Idempotency-Key: the same key again answers the same counts and writes nothing. 409 ALREADY_CONFIRMED (another Confirm), STATEMENT_NOT_READY, VERSION_MISMATCH (a choice was saved meanwhile), PERIOD_CLOSED (an expense or income row is dated in a closed month, MUT-1200, MUT-1452: nothing is written; links and skips are never locked); ' +
        '422 with a `reason` when a row can’t be written as chosen, LINK_TARGET_NOT_FOUND when an entry a row links to is gone, changed or taken by another statement meanwhile (nothing is written; read the statement again). Entries made here count against no plan cap (the read was counted at upload). ' +
        '403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant.',
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'bank-statements.confirm')] as const,
      request: { params: ReadIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: json('Confirmed', ConfirmResultSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const { user } = sessionAuth(c);
      const readId = c.req.valid('param').readId;
      const requestKey = confirmRequestKey(c);
      // One more pass when a choice is saved between working out the entries and taking the read's lock.
      for (let attempt = 0; ; attempt += 1) {
        // `organization` is the upload's profile; for an agent's review (MUT-1391) the one it is stored in, and every row names its own.
        const { read, home: organization, agentOf } = await findRead(c, readId);
        if (read.status === 'CONFIRMED') return confirmedAlready(c, read, requestKey);
        if ((read.status !== 'DONE' && read.status !== 'REVIEW') || !read.result) throw new ApiError('CONFLICT', 'The statement is not ready to confirm', { reason: 'STATEMENT_NOT_READY' });
        const reading = read.result;
        const { results, choices, invalidTargets, targets, profileOf, foundIn } = await decisions(c, read, reading);
        // MUT-1358: a profile chosen for a row that the person may no longer write expenses in refuses the whole Confirm.
        if (invalidTargets.length > 0) throw invalid('targetProfileId', 'TARGET_NOT_ALLOWED', 'You do not write expenses in a profile chosen for a row');
        // MUT-1472: the account the statement is from: linked, else a live account of its kind with its last 4 digits.
        const accountKind = statementAccountKind(reading.kind);
        const accountId = read.paymentAccountId ?? (accountKind && reading.accountTail ? ((await store.paymentAccounts.findByTail(organization.id, accountKind, reading.accountTail))?.id ?? null) : null);
        // MUT-1358: another profile's rows carry that profile's own account of the same kind and last digits, never the upload's.
        const otherProfiles = [...new Set([...[...choices.values()].flatMap((x) => (x.targetProfileId && x.targetProfileId !== organization.id ? [x.targetProfileId] : [])), ...(foundIn?.values() ?? [])])];
        const accounts = new Map(
          await Promise.all(
            otherProfiles.map(async (profileId) => [profileId, { kind: accountKind, id: accountKind && reading.accountTail ? ((await store.paymentAccounts.findByTail(profileId, accountKind, reading.accountTail))?.id ?? null) : null }] as const),
          ),
        );
        const own = agentOf ? await ownReceipts(reading, targets) : null;
        const planned = planConfirm(reading, results, choices, {
          malafat: malafatBlocksMoney(organization), requestId: c.get('requestId'), account: { kind: accountKind, id: accountId },
          profileId: organization.id, accounts, malafatProfiles: new Set(targets.filter(malafatBlocksMoney).map((o) => o.id)),
          receipts: await linkedReceipts(organization.id, reading, results, choices, profileOf),
          ...(profileOf ? { profileOf } : {}),
          ...(foundIn ? { foundIn } : {}),
          ...(own ? { ownReceipts: new Map([...own].map(([rowKey, r]) => [rowKey, r.id])) } : {}),
        });
        if (planned.kind === 'refused') throw invalid('choices', planned.refusal.reason, 'A row can’t be written as chosen');
        const { plan } = planned;
        await assertStillOurs(c, plan.refs);
        if (own) await bringReceipts(c, plan, own, targets);
        const now = c.get('now')();
        const statementMonth = statementMonthOf(reading) ?? usageMonthOf(now);
        const result = await store.bankStatementReads.confirm({
          organizationId: organization.id, readId, expectedVersion: read.version, confirmId: randomUUID(), statementMonth, requestKey, userId: user.id, at: now,
          entries: plan.entries, counts: plan.counts, paymentAccountId: accountId, audit: (made) => confirmAudit(c, readId, made, plan.counts, organization, agentOf !== undefined), ...(agentOf ? { agentOf } : {}),
        });
        if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such statement read');
        if (result.kind === 'already_confirmed') return confirmedAlready(c, result.record, requestKey);
        if (result.kind === 'not_ready') throw new ApiError('CONFLICT', 'The statement is not ready to confirm', { reason: 'STATEMENT_NOT_READY' });
        if (result.kind === 'link_gone') throw invalid('linkTo', 'LINK_TARGET_NOT_FOUND', 'An entry a row links to is gone or already on a statement');
        if (result.kind === 'stale') {
          if (attempt === 0) continue;
          throw versionMismatch(result.record.version);
        }
        if (agentOf && profileOf) reviewConfirmed(reading, results, choices, profileOf, plan.counts);
        else await learnNames(c, reading, choices, organization.id);
        return c.json({ readId, confirmId: result.confirm.id, status: 'CONFIRMED' as const, statementMonth: result.confirm.statementMonth, counts: result.confirm.counts }, 200);
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bank-statements/reads/{readId}/confirm/undo',
      tags: ['Bank statements'],
      summary: 'Take back what Confirm wrote, while none of it was touched (MUT-1135)',
      description:
        'Deletes exactly the expenses Confirm made, takes back the income it recorded (as an undone capture), removes its LINK marks and the row keys it stored, and puts the read back to REVIEW with its choices. ' +
        'Only while every entry it made is untouched: not edited, deleted, marked No receipt, given a receipt, an invoice or an allocation (409 UNDO_TOO_LATE otherwise; nothing changes). The server checks the entries, not the time. ' +
        '409 STATEMENT_NOT_CONFIRMED when the read is not confirmed; Undo gives the read its 7 days again; 404 once the read is gone (deleted, or swept after 7 days). Needs Idempotency-Key. Answers the read.',
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'bank-statements.confirm-undo')] as const,
      request: { params: ReadIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: json('Back in review', StatementReadSchema), ...conflictResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertStatementRole(c);
      const readId = c.req.valid('param').readId;
      const { home, agentOf } = await findRead(c, readId);
      const result = await store.bankStatementReads.undoConfirm({ organizationId: home.id, readId, at: c.get('now')(), audit: (made) => confirmAudit(c, readId, made, null, home, agentOf !== undefined), ...(agentOf ? { agentOf } : {}) });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such statement read');
      if (result.kind === 'not_confirmed') throw new ApiError('CONFLICT', 'This statement is not confirmed', { reason: 'STATEMENT_NOT_CONFIRMED' });
      if (result.kind === 'too_late') throw new ApiError('CONFLICT', 'An entry from this statement was changed since', { reason: 'UNDO_TOO_LATE' });
      if (agentOf) options.agentReviews?.events.emit('claude_review_undone', {});
      return c.json(await present(c, result.record), 200);
    },
  );

  const FileLinkSchema = z
    .object({ url: z.string().url(), expiresAt: z.string().datetime(), mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']) })
    .openapi('StatementFileLink');
  const FileQuerySchema = z.object({ disposition: z.enum(['inline', 'attachment']).default('inline') });
  const fileGone = () => new ApiError('NOT_FOUND', 'The statement file is not stored', { reason: 'FILE_GONE' });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads/{readId}/file',
      tags: ['Bank statements'],
      summary: 'A short-lived signed link to the statement’s original file (MUT-1495)',
      description:
        `Valid for ${STATEMENT_FILE_URL_TTL_SECONDS} seconds. Only the profile's members (an accountant reads). 404 FILE_GONE when no file is stored (\`hasFile\` false). ` +
        'The file and the link are never logged. 403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.379.0-mut1495.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReadIdParamSchema, query: FileQuerySchema },
      responses: { 200: json('The link', FileLinkSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      assertStatementRole(c);
      const read = await store.bankStatementReads.get(organization.id, c.req.valid('param').readId);
      if (!read) throw new ApiError('NOT_FOUND', 'No such statement read');
      if (!read.storageKey) throw fileGone();
      const mimeType = read.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png';
      const filename = `statement.${mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg'}`;
      const signed = await storage().signDownload(read.storageKey, { filename, mimeType, ttlSeconds: STATEMENT_FILE_URL_TTL_SECONDS, now: c.get('now')(), disposition: c.req.valid('query').disposition });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), mimeType }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads/{readId}/thumbnail',
      tags: ['Bank statements'],
      summary: 'A short-lived signed link to the statement’s first page as a small image (MUT-1495)',
      description:
        'A WebP, at most 480 px on its longest side, made the first time it is asked for and kept beside the file (removed with it). ' +
        `Valid for ${STATEMENT_FILE_URL_TTL_SECONDS} seconds. 404 FILE_GONE when no file is stored; 404 THUMBNAIL_UNAVAILABLE when this server makes none or the file can't be drawn (show a plain tile). Since 1.379.0-mut1495.`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 200: json('The link', FileLinkSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      assertStatementRole(c);
      const read = await store.bankStatementReads.get(organization.id, c.req.valid('param').readId);
      if (!read) throw new ApiError('NOT_FOUND', 'No such statement read');
      if (!read.storageKey) throw fileGone();
      const files = storage();
      const key = statementThumbnailKey(read.storageKey);
      if (!(await files.head(key))) {
        const unavailable = () => new ApiError('NOT_FOUND', 'No thumbnail for this statement', { reason: 'THUMBNAIL_UNAVAILABLE' });
        if (!options.render) throw unavailable();
        const body = await files.read(read.storageKey);
        if (!body) throw fileGone();
        const rendered = await options.render(new Uint8Array(await new Response(body).arrayBuffer()), read.mimeType);
        if (rendered.kind !== 'READY') {
          options.logger?.info({ requestId: c.get('requestId'), readId: read.id, code: rendered.code }, 'statement thumbnail not made');
          throw unavailable();
        }
        await files.write(key, rendered.webp, 'image/webp');
      }
      const signed = await files.signDownload(key, { filename: 'statement.webp', mimeType: 'image/webp', ttlSeconds: STATEMENT_FILE_URL_TTL_SECONDS, now: c.get('now')(), disposition: 'inline' });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), mimeType: 'image/webp' as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/bank-statements/reads/{readId}',
      tags: ['Bank statements'],
      summary: 'Delete a statement read, its file and its thumbnail now, in any state (MUT-791, ADR-510)',
      description: 'A confirmed statement too. The entries made from it stay. 404 when there is no such read.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 204: { description: 'Deleted' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const readId = c.req.valid('param').readId;
      const { home, agentOf } = await findRead(c, readId);
      const removed = await store.bankStatementReads.remove(home.id, readId, agentOf);
      if (!removed) throw new ApiError('NOT_FOUND', 'No such statement read');
      if (removed.storageKey) {
        const files = storage();
        await files.remove(removed.storageKey);
        await files.remove(statementThumbnailKey(removed.storageKey)).catch(() => undefined);
      }
      await audit(c, 'bank_statement.deleted', readId, home);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: STATEMENT_READ_JOB_PATH,
      tags: ['Bank statements'],
      summary: 'Read the next pages of a statement (Cloud Tasks), or sweep (Cloud Scheduler) (MUT-791)',
      description:
        'With `{readId}`: claim the read for 90 s and read its next two pages; the last window ends it DONE. ' +
        'With no body: ask again for reads whose claim lapsed, give up on those past 3 tries or 30 minutes on one window, and delete expired reads with their files. ' +
        'Google OIDC only.',
      security: [{ googleOidc: [] }],
      request: { body: { required: false, content: { 'application/json': { schema: ReadJobRequestSchema } } } },
      responses: {
        200: json('An end state, a window read, or the sweep ran', ReadJobResultSchema),
        401: errorOf('JOB_UNAUTHORIZED'),
        422: errorOf('VALIDATION_FAILED'),
        503: { description: 'retry: the OCR service timed out or is unavailable; or JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ReadJobResultSchema.or(ErrorEnvelopeSchema) } } },
      },
    }),
    async (c) => {
      const raw = (await c.req.text()).trim();
      if (raw === '') {
        const swept = await options.reader.sweep();
        // MUT-1391: the sweep's five minutes also carry the one push of an agent's review nobody opened. Never fails the sweep.
        await options.agentReviews?.push.run(c.get('now')());
        return c.json({ status: 'swept' as const, ...swept }, 200);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ApiError('VALIDATION_FAILED', 'The body must be {"readId": "<uuid>"} or empty');
      }
      const body = ReadJobRequestSchema.safeParse(parsed);
      if (!body.success) throw new ApiError('VALIDATION_FAILED', 'The body must be {"readId": "<uuid>"} or empty');
      const status = await options.reader.readOne(body.data.readId);
      return status === 'retry' ? c.json({ status }, 503) : c.json({ status }, 200);
    },
  );

  return app;
}
