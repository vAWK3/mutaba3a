import { DOCUMENT_LANGUAGES, documentNumberLabel, type DocumentLanguage } from '../issuing/labels.js';
import { ISSUED_DOC_TYPES } from '../issuing/types.js';
import { renderIssuedWithLogo, type IssuedPdf } from './issuing.js';
import type { RateLimiter } from '../rate-limit.js';
import type { Logger } from '../logger.js';
import { pullStream } from '../http/pull-stream.js';
import { ZIP_MIME } from '../period-pack/index.js';
import { buildStatement, type StatementView } from '../statements/build.js';
import { MAX_STATEMENT_PDF_LINES } from '../statements/links.js';
import { renderStatementPdf } from '../statements/pdf/render.js';
import { businessOf, longDate, withSign } from '../statements/pdf/model.js';
import { caseSummaryModel, type CaseSummaryModel } from '../collections/case-file/summary-model.js';
import { renderCaseSummaryPdf, renderLetterPdf, type LetterModel } from '../collections/case-file/pdf.js';
import { caseFileZip, safeEntryName, type CaseFileEntry } from '../collections/case-file/zip.js';
import { fill, LETTER_SIGNATURE_LABEL, LETTER_SUBJECT_LABEL, LETTER_TEMPLATES } from '../collections/case-file/labels.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import type { IssuedDocumentRecord } from '../repositories/ports.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { ServerEvents } from '../analytics/server-events.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { collectionsOn } from '../collections/flag.js';
import { effectivePolicyOf, levelOf, SPACING_MAX, STAGE_DEADLINE_MAX, STAGE_OFFSET_MAX, stagesProblem, type EffectivePolicy } from '../collections/policy.js';
import { COLLECTION_LEVELS, COLLECTION_PAUSE_REASONS, COLLECTION_STAGES, stagesForLevel, type CollectionLevel, type CollectionPolicyInput, type CollectionSequenceRecord } from '../collections/records.js';
import { applyPatch, auditSequence, endSequence, oldestDueOf, sentStepsOf, viewOf, type ChangeContext, type SequenceView } from '../collections/sequences.js';
import { stepOfSend } from '../collections/steps.js';
import { CASE_ITEMS, caseOpenFor, type CaseView } from '../collections/case.js';
import { caseViewOf, thresholdsOf } from '../collections/case-load.js';
import { CASE_EVIDENCE_KINDS, type CaseEvidenceRecord } from '../collections/records.js';
import { randomUUID } from 'node:crypto';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { checkPaperFile } from '../business-papers/papers.js';
import { serializeFile, signedFile } from './business-papers.js';
import type { AttachmentRecord } from '../repositories/ports.js';
import { addDays, todayIn, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { formatMoney, isSupportedCurrency, parseMoney, type Currency } from '../money.js';
import { decodeCursor, encodeCursor, parseLimit } from '../pagination.js';
import { isOwner } from '../payment-accounts/transfer.js';
import { canIssueOn, isBusinessProfile, notOwner } from '../personal-profile.js';
import { CONTACT_CHANNEL_OF_WIRE, overdueItemsOf, WIRE_OF_CHANNEL } from '../reminders/customer-reminder.js';
import { startOfLocalDay } from '../reminders/local-time.js';
import type { CustomerRecord, CustomerReminderLogRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { CurrencySchema, CustomerIdParamSchema, IfMatchHeaderSchema, IsoDateSchema } from '../schemas.js';
import { ifMatch } from '../if-match.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { idempotentWhenKeyed } from '../idempotency.js';

/**
 * MUT-2322 (epic MUT-2321): Collections over the API. A profile's policy; a sequence per customer and currency (start,
 * pause, resume, stop); the next step computed from the reminder log; contacts the person logs by hand. Steps go out
 * through Remind (customer-reminders.ts) from the person's own app: the server never sends. 404 while COLLECTIONS is
 * off; 404 NOT_A_BUSINESS_PROFILE on a personal profile. Start, pause, resume, stop and logging a contact: owners,
 * co-owners and bookkeepers; the policy: owners and co-owners; accountants read.
 */

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const StageSchema = z.enum(COLLECTION_STAGES).openapi('CollectionStage');
const CurrencyParamSchema = CustomerIdParamSchema.extend({ currency: CurrencySchema });
const IfMatchOptionalSchema = z.object({ 'if-match': z.string().optional().openapi({ description: 'The `version` you read; a stale one is 409 VERSION_MISMATCH. Optional.' }) });

/** How far ahead a promise date may be, and how far back a logged contact. */
export const PROMISE_MAX_DAYS = 180;
export const CONTACT_BACKDATE_MAX_DAYS = 30;

const StageRuleSchema = z
  .object({
    key: StageSchema,
    offsetDays: z.number().int().min(0).max(STAGE_OFFSET_MAX).openapi({ description: 'Days after the anchor (the oldest overdue due day) the step is due.' }),
    deadlineDays: z.number().int().min(1).max(STAGE_DEADLINE_MAX).nullable().openapi({ description: 'The pay-by days the step’s message names; null for none.' }),
  })
  .openapi('CollectionStageRule');

const PolicySchema = z
  .object({
    version: z.number().int().openapi({ description: 'Send it back as If-Match with the next PUT.' }),
    custom: z.boolean().openapi({ description: 'True when the profile changed something; false = the defaults throughout.' }),
    autoStart: z.boolean().openapi({ description: 'Start a sequence by itself for every late customer (the daily run). Off by default.' }),
    stages: z.array(StageRuleSchema),
    minDaysBetweenSteps: z.number().int(),
    defaults: z.object({ stages: z.array(StageRuleSchema), minDaysBetweenSteps: z.number().int() }).openapi({ description: 'The country’s defaults, for Reset.' }),
    case: z
      .object({ minDaysOverdue: z.number().int(), minAmount: z.record(z.string(), z.string()), minAttempts: z.number().int(), defaults: z.object({ minDaysOverdue: z.number().int(), minAmount: z.record(z.string(), z.string()), minAttempts: z.number().int() }) })
      .nullable()
      .openapi({ description: 'MUT-2323: when a collection file is ready; null where the country has none.' }),
  })
  .openapi('CollectionPolicy');

const PutPolicySchema = z
  .object({
    autoStart: z.boolean(),
    stages: z.array(StageRuleSchema).max(COLLECTION_STAGES.length).nullable().openapi({ description: 'In the order friendly, firm, final, prelegal (any may be left out), offsets rising. Null: the defaults.' }),
    minDaysBetweenSteps: z.number().int().min(1).max(SPACING_MAX).nullable().openapi({ description: 'Null: the default.' }),
    case: z.lazy(() => CaseThresholdsSchema).optional().openapi({ description: 'MUT-2323: the collection file’s thresholds; absent: unchanged.' }),
  })
  .openapi('PutCollectionPolicyRequest');

const NextStepSchema = z
  .object({
    stage: StageSchema,
    dueOn: IsoDateSchema,
    deadlineOn: IsoDateSchema.nullable().openapi({ description: 'The pay-by day the message names if it goes out today (final and pre-legal).' }),
    due: z.boolean().openapi({ description: '`dueOn` is today or earlier in the profile’s zone.' }),
  })
  .openapi('CollectionNextStep');

const SequenceSchema = z
  .object({
    id: z.string().uuid(),
    customerId: z.string().uuid(),
    currency: CurrencySchema,
    state: z.enum(['ACTIVE', 'PAUSED', 'ENDED']).openapi({ description: 'ENDED with endReason PAID and a null endedAt: nothing is overdue now; the daily run records the end.' }),
    anchorOn: IsoDateSchema,
    startedAt: z.string().datetime(),
    startedBy: z.enum(['person', 'auto']),
    pausedAt: z.string().datetime().nullable(),
    pauseReason: z.enum(COLLECTION_PAUSE_REASONS).nullable(),
    promisedOn: IsoDateSchema.nullable(),
    endedAt: z.string().datetime().nullable(),
    endReason: z.enum(['PAID', 'STOPPED', 'CASE', 'CUSTOMER_ARCHIVED']).nullable(),
    version: z.number().int(),
    nextStep: NextStepSchema.nullable(),
    stages: z.array(StageSchema).openapi({ description: 'MUT-2338: the stages the customer’s level runs, in order (the track to draw). After the last one is sent the sequence stays ACTIVE with no next step.' }),
    stepsSent: z.array(z.object({ stage: StageSchema, on: IsoDateSchema })),
  })
  .openapi('CollectionSequence');

const ContactSchema = z
  .object({
    id: z.string().uuid(),
    at: z.string().datetime(),
    channel: z.enum(['whatsapp', 'email', 'copy', 'document_email', 'phone_call', 'in_person', 'letter']),
    stage: StageSchema.nullable(),
    registered: z.boolean().nullable().openapi({ description: 'A letter sent by registered mail.' }),
  })
  .openapi('CollectionContact');

const ChecklistItemSchema = z
  .object({
    item: z.enum(CASE_ITEMS).openapi({ description: 'agreement (signed, with the fees), service_proof (the work or goods were delivered), attempts (contacts at the minimum), prelegal (the pre-legal notice went out and its days passed).' }),
    state: z.enum(['met', 'missing']),
    source: z.enum(['agreement', 'quote', 'document', 'evidence', 'log']).nullable().openapi({ description: 'What met it: a fee agreement, an accepted quote, an issued document, attached evidence, the contact log.' }),
  })
  .openapi('CollectionFileChecklistItem');

const EvidenceSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(CASE_EVIDENCE_KINDS),
    currency: CurrencySchema.nullable().openapi({ description: 'Null: for every currency.' }),
    addedAt: z.string().datetime(),
    file: z.object({ name: z.string(), mimeType: z.string(), sizeBytes: z.number().int(), ready: z.boolean().openapi({ description: 'Uploaded, scanned and clean: it counts and can be opened.' }) }),
  })
  .openapi('CollectionFileEvidence');

const CaseSchema = z
  .object({
    available: z.boolean().openapi({ description: 'False where the profile’s country has no collection file, or the customer is on Reminders only; the other fields are then absent.' }),
    ready: z.boolean().optional().openapi({ description: 'Days overdue, the amount and the contacts are at their minimums, and it is not dismissed. The checklist is shown, not required.' }),
    daysOverdue: z.number().int().optional(),
    attempts: z.number().int().optional(),
    checklist: z.array(ChecklistItemSchema).optional(),
    dismissedUntil: IsoDateSchema.nullable().optional(),
    actedAt: z.string().datetime().nullable().optional().openapi({ description: 'The owner took it further (the sequence ended CASE). Reopen = start a new sequence.' }),
    lastExportedAt: z.string().datetime().nullable().optional(),
    smallClaimsCeiling: z.string().nullable().optional().openapi({ description: 'The small-claims ceiling in force today in this currency (data, shown only), or null.' }),
    evidence: z.array(EvidenceSchema).optional().openapi({ description: 'Owners, co-owners, bookkeepers and accountants; absent for others.' }),
  })
  .openapi('CollectionFile');

const LevelSchema = z.enum(COLLECTION_LEVELS).openapi('CollectionLevel', { description: 'REMINDERS: the friendly and firm steps only. ESCALATE: through the final and pre-legal notices, with a collection file.' });

const LevelSourceSchema = z.enum(['customer', 'default']).openapi({ description: 'The customer’s own choice, or the profile’s default.' });

const CustomerLevelSchema = z.object({ customerId: z.string().uuid(), level: LevelSchema, levelSource: LevelSourceSchema }).openapi('CustomerCollectionLevel');

const CustomerCollectionsSchema = z
  .object({
    customerId: z.string().uuid(),
    level: LevelSchema,
    levelSource: LevelSourceSchema,
    levelEditable: z.boolean().openapi({ description: 'True for owners and co-owners.' }),
    currencies: z.array(
      z.object({
        currency: CurrencySchema,
        documents: z
          .array(z.object({ id: z.string().uuid(), docType: z.enum(ISSUED_DOC_TYPES), number: z.string() }))
          .optional()
          .openapi({ description: 'MUT-2389: the issued documents of what is overdue, as the collection file’s ZIP carries them.' }),
        outstanding: z.string().openapi({ description: 'What is overdue now in this currency, a decimal string.' }),
        overdueCount: z.number().int(),
        oldestDueOn: IsoDateSchema.nullable(),
        sequence: SequenceSchema.nullable().openapi({ description: 'The open sequence (or one that ends on this read); null when there is none.' }),
        attempts: z.number().int().openapi({ description: 'Live contacts in this currency: every send and every logged contact.' }),
        contacts: z.array(ContactSchema).openapi({ description: 'The newest 20, newest first. Never the message.' }),
        case: CaseSchema.openapi({ description: 'MUT-2323: the collection file for this customer in this currency.' }),
      }),
    ),
  })
  .openapi('CustomerCollections');

const ListItemSchema = z
  .object({
    sequenceId: z.string().uuid(),
    customerId: z.string().uuid(),
    customerName: z.string(),
    currency: CurrencySchema,
    state: z.enum(['ACTIVE', 'PAUSED']),
    stage: StageSchema.nullable().openapi({ description: 'The next step’s stage; null when none is left or it is paused.' }),
    dueOn: IsoDateSchema.nullable(),
    pauseReason: z.enum(COLLECTION_PAUSE_REASONS).nullable(),
    promisedOn: IsoDateSchema.nullable(),
    level: LevelSchema,
    stages: z.array(StageSchema).openapi({ description: 'The stages the level runs.' }),
    sent: z.array(StageSchema).openapi({ description: 'The stages already sent, oldest first.' }),
    file: z
      .object({ ready: z.boolean(), missing: z.number().int().openapi({ description: 'Checklist items still missing.' }) })
      .nullable()
      .optional()
      .openapi({ description: 'MUT-2389: the collection file of a running row whose every step is sent; null before that, while paused, or where the customer has no file (Reminders only, or a country without one).' }),
  })
  .openapi('CollectionListItem');

/** MUT-2323: the policy's collection-file thresholds (null: the country's). */
const CaseThresholdsSchema = z
  .object({
    minDaysOverdue: z.number().int().min(1).max(3650).nullable(),
    minAmount: z.record(z.string(), z.string()).nullable().openapi({ description: 'Per currency, a decimal string; null: the country’s.' }),
    minAttempts: z.number().int().min(0).max(50).nullable(),
  })
  .openapi('CollectionFileThresholdsInput');

const ClosedFileSchema = z.object({ customerId: z.string().uuid(), currency: CurrencySchema, closedAt: z.string().datetime() }).openapi('CollectionClosedFile');

const ListSchema = z
  .object({
    items: z.array(ListItemSchema),
    nextCursor: z.string().nullable(),
    closedFiles: z
      .array(ClosedFileSchema)
      .optional()
      .openapi({ description: 'MUT-2389: files the owner closed with no collection running since, so a late row can read File closed. On the first page only (no `cursor`), whatever `state`; absent on later pages.' }),
  })
  .openapi('CollectionList');

const PauseSchema = z
  .object({
    reason: z.enum(COLLECTION_PAUSE_REASONS),
    promisedOn: IsoDateSchema.optional().openapi({ description: `PROMISED only, required: the day the customer promised to pay (after today, within ${PROMISE_MAX_DAYS} days). The sequence resumes the day after it, counting from it.` }),
  })
  .openapi('PauseCollectionRequest');

const ContactAttemptSchema = z
  .object({
    currency: CurrencySchema,
    channel: z.enum(['phone_call', 'in_person', 'letter']),
    on: IsoDateSchema.optional().openapi({ description: `The day of the contact (default today; up to ${CONTACT_BACKDATE_MAX_DAYS} days back). Only today’s can be undone.` }),
    registered: z.boolean().optional().openapi({ description: 'letter only: sent by registered mail.' }),
    stage: StageSchema.optional().openapi({ description: 'The step this contact was (“I called instead”): it must be the next one. Absent: a step that is due is recorded.' }),
    promisedOn: IsoDateSchema.optional().openapi({ description: 'The customer promised to pay by this day: the active sequence pauses until it.' }),
  })
  .openapi('ContactAttemptRequest');

const ContactRecordedSchema = z.object({ id: z.string().uuid(), at: z.string().datetime(), stage: StageSchema.nullable(), sequence: SequenceSchema.nullable() }).openapi('ContactAttemptRecorded');

const ListQuerySchema = z.object({
  state: z.enum(['due', 'active', 'paused', 'case_ready']).optional().openapi({ description: 'due: active with a step due today or earlier (the default); active; paused; case_ready (MUT-2323): an open collection whose file is ready and not taken further.' }),
  limit: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

export interface CollectionRouteOptions {
  store: LedgerStore;
  events: ServerEvents;
  /** MUT-2323: where evidence files live; null: the evidence routes answer 503 ATTACHMENTS_NOT_CONFIGURED. */
  storage?: AttachmentStorage | null;
  uploadTtlSeconds?: number;
  /** MUT-2333: the issued documents' renderer and signer (the case file carries signed copies); null: 503 SIGNING_NOT_CONFIGURED when there are documents. */
  issuedPdf?: IssuedPdf | null;
  /** MUT-2333: case files per person per hour (CASE_FILE_POLICY). */
  caseFileLimiter?: RateLimiter;
  /** MUT-2333: tests make the limits small. */
  caseFileLimits?: { maxFiles: number; maxBytes: number };
  /** MUT-2333: tests swap the PDF engine for a stub. */
  renderCaseSummary?: (m: CaseSummaryModel) => Promise<Uint8Array>;
  renderLetter?: (m: LetterModel) => Promise<Uint8Array>;
  logger?: Pick<Logger, 'error'>;
  /** MUT-1972 (DOCUMENT_LOOK_V2): the case file's statement prints on the invoice look. */
  statementLookV2?: boolean;
}

/** MUT-2333: a case file holds at most this many files and bytes (413 CASE_FILE_TOO_LARGE), and a person makes ten an hour. */
export const CASE_FILE_LIMITS = { maxFiles: 50, maxBytes: 40 * 1024 * 1024 } as const;
export const CASE_FILE_POLICY = { perUserPerHour: 10 } as const;

/** MUT-2323: how long a dismissed collection file stays off Home and the ready list, at most. */
export const DISMISS_MAX_DAYS = 365;
export const caseEvidenceStorageKey = (organizationId: string, fileId: string) => `org/${organizationId}/case-evidence/${fileId}`;

type Auth = ReturnType<typeof sessionAuth>;

export function collectionRoutes(options: CollectionRouteOptions): OpenAPIHono<AppEnv> {
  const { store, events, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The flag and a business profile whose jurisdiction has collection rules; then the policy. */
  async function gate(c: Context<AppEnv>): Promise<{ auth: Auth; policy: EffectivePolicy }> {
    if (!(await collectionsOn(c, store))) throw new ApiError('NOT_FOUND', 'Not found');
    const auth = sessionAuth(c);
    if (!isBusinessProfile(auth.organization)) throw new ApiError('NOT_FOUND', 'Collections are for business profiles', { reason: 'NOT_A_BUSINESS_PROFILE' });
    const policy = await effectivePolicyOf(store, auth.organization.id);
    if (!policy) throw new ApiError('NOT_FOUND', 'Collections are not offered in this profile’s country', { reason: 'COLLECTIONS_NOT_AVAILABLE' });
    return { auth, policy };
  }

  /** Owners, co-owners and bookkeepers (as Remind, MUT-2006). */
  async function actor(c: Context<AppEnv>) {
    const g = await gate(c);
    if (!canIssueOn(g.auth.organization, g.auth.user.id, g.auth.membershipRole)) throw notOwner();
    return g;
  }

  async function customerOf(organizationId: string, customerId: string): Promise<CustomerRecord> {
    const customer = await store.customers.getById(organizationId, customerId);
    if (!customer || customer.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'No such customer');
    return customer;
  }

  const changeCtx = (c: Context<AppEnv>, auth: Auth): ChangeContext => ({ store, events, organization: auth.organization, userId: auth.user.id, requestId: c.get('requestId'), at: c.get('now')() });

  function serializePolicy(policy: EffectivePolicy) {
    const r = policy.record;
    return {
      version: policy.version,
      custom: r !== null && (r.stages !== null || r.minDaysBetweenSteps !== null || r.autoStart),
      autoStart: policy.autoStart,
      stages: policy.stages.map((s) => ({ ...s })),
      minDaysBetweenSteps: policy.minDaysBetweenSteps,
      defaults: { stages: policy.rules.stages.map((s) => ({ ...s })), minDaysBetweenSteps: policy.rules.minDaysBetweenSteps },
      case: policy.rules.case ? casePolicyOf(policy) : null,
    };
  }

  /** MUT-2323: the thresholds in force and the country's, amounts as decimal strings. */
  function casePolicyOf(policy: EffectivePolicy) {
    const rules = policy.rules.case!;
    const decimals = (m: Readonly<Record<string, bigint>>) => Object.fromEntries(Object.entries(m).map(([cur, minor]) => [cur, formatMoney({ minor, currency: cur as Currency })]));
    const t = thresholdsOf(rules, policy);
    return { minDaysOverdue: t.minDaysOverdue, minAmount: decimals(t.minAmount), minAttempts: t.minAttempts, defaults: { minDaysOverdue: rules.minDaysOverdue, minAmount: decimals(rules.minAmount), minAttempts: rules.minAttempts } };
  }

  /** A view as the API reads it. An open sequence with nothing overdue reads as ended (PAID); the daily run records it. */
  function serializeView(view: SequenceView) {
    const q = view.sequence;
    const paidNow = q.state !== 'ENDED' && view.overdue.length === 0;
    return {
      id: q.id,
      customerId: q.customerId,
      currency: q.currency as Currency,
      state: paidNow ? ('ENDED' as const) : q.state,
      anchorOn: q.anchorOn,
      startedAt: q.startedAt.toISOString(),
      startedBy: q.startedByUserId ? ('person' as const) : ('auto' as const),
      pausedAt: paidNow ? null : (q.pausedAt?.toISOString() ?? null),
      pauseReason: paidNow ? null : q.pauseReason,
      promisedOn: paidNow ? null : q.promisedOn,
      endedAt: q.endedAt?.toISOString() ?? null,
      endReason: paidNow ? ('PAID' as const) : q.endReason,
      version: q.version,
      nextStep: view.nextStep,
      stages: view.stages,
      stepsSent: view.sent,
    };
  }

  function serializeContact(r: CustomerReminderLogRecord) {
    return { id: r.id, at: r.remindedAt.toISOString(), channel: WIRE_OF_CHANNEL[r.channel] as z.infer<typeof ContactSchema>['channel'], stage: r.stage, registered: r.registered };
  }

  /** The open sequence of a customer in a currency, or 404 NO_SEQUENCE. */
  async function openSequence(organization: Organization, customerId: string, currency: string): Promise<CollectionSequenceRecord> {
    const open = (await store.collectionSequences.openOf(organization.id, customerId)).find((q) => q.currency === currency);
    if (!open) throw new ApiError('NOT_FOUND', 'There is no collection for this customer in this currency', { reason: 'NO_SEQUENCE' });
    return open;
  }

  function checkVersion(c: Context<AppEnv>, sequence: CollectionSequenceRecord) {
    const raw = c.req.header('If-Match');
    if (raw === undefined) return;
    const version = Number(raw.trim().replace(/^"|"$/g, ''));
    if (!Number.isInteger(version) || version < 1) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a positive integer version', { field: 'If-Match' });
    if (version !== sequence.version) throw versionMismatch(sequence.version);
  }

  async function bodyOf(c: Context<AppEnv>, organization: Organization, policy: EffectivePolicy, sequence: CollectionSequenceRecord) {
    return serializeView(await viewOf(store, organization, policy, sequence, c.get('now')()));
  }

  /** MUT-2389: closed files as the chase card reads them: acted on, nothing running since, still on a level with a file. */
  async function closedFilesOf(organizationId: string, policy: EffectivePolicy) {
    if (!policy.rules.case) return [];
    const acted = (await store.collectionCases.listOf(organizationId)).filter((r) => r.actedAt !== null);
    const customerIds = [...new Set(acted.map((r) => r.customerId))];
    const byCustomer = new Map(
      await Promise.all(
        customerIds.map(async (id) => {
          const [open, level] = await Promise.all([store.collectionSequences.openOf(organizationId, id), store.customers.collectionLevelOf(organizationId, id)]);
          return [id, { open: new Set(open.map((q) => q.currency)), hasFile: levelOf(level, policy).level === 'ESCALATE' }] as const;
        }),
      ),
    );
    return acted
      .filter((r) => byCustomer.get(r.customerId)!.hasFile && !byCustomer.get(r.customerId)!.open.has(r.currency))
      .map((r) => ({ customerId: r.customerId, currency: r.currency as Currency, closedAt: r.actedAt!.toISOString() }));
  }

  // ---- The policy ----------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/collections/policy',
      tags: ['Collections'],
      summary: 'The profile’s collection steps and spacing, over its country’s defaults (MUT-2322)',
      description: 'Everyone on the profile reads it, accountants too. 404 while COLLECTIONS is off; 404 NOT_A_BUSINESS_PROFILE; 404 COLLECTIONS_NOT_AVAILABLE where the country has no collection rules.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      responses: { 200: { description: 'The policy', content: { 'application/json': { schema: PolicySchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { policy } = await gate(c);
      return c.json(serializePolicy(policy), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/collections/policy',
      tags: ['Collections'],
      summary: 'Replace the profile’s collection steps, spacing and auto start (MUT-2322, If-Match)',
      description: 'Owners and co-owners (403 ROLE_NOT_PERMITTED otherwise). Null fields go back to the defaults. 422 STAGES_INVALID (order, each once, offsets rising). 409 VERSION_MISMATCH. Sequences already running take the new steps from their next one.',
      security: SESSION_ONLY,
      middleware: [ifMatch()] as const,
      request: { headers: IfMatchHeaderSchema, body: jsonBody(PutPolicySchema) },
      responses: { 200: { description: 'The policy now', content: { 'application/json': { schema: PolicySchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      if (!isOwner(auth)) throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners set how customers are chased', { action: 'collections.policy', role: auth.firmRole ?? auth.membershipRole ?? 'ACCOUNTANT' });
      const expected = c.get('expectedVersion');
      const body = c.req.valid('json');
      const problem = body.stages ? stagesProblem(body.stages) : null;
      if (problem) throw new ApiError('VALIDATION_FAILED', problem, { reason: 'STAGES_INVALID', field: 'stages' });
      const keep = policy.record;
      const caseIn = body.case;
      const input: CollectionPolicyInput = {
        autoStart: body.autoStart,
        stages: body.stages,
        minDaysBetweenSteps: body.minDaysBetweenSteps,
        caseMinDaysOverdue: caseIn ? caseIn.minDaysOverdue : (keep?.caseMinDaysOverdue ?? null),
        caseMinAmount: caseIn ? minorAmounts(caseIn.minAmount) : (keep?.caseMinAmount ?? null),
        caseMinAttempts: caseIn ? caseIn.minAttempts : (keep?.caseMinAttempts ?? null),
        defaultLevel: keep?.defaultLevel ?? null,
      };
      const result = await store.collectionPolicies.put({ organizationId: auth.organization.id, expectedVersion: expected, policy: input, userId: auth.user.id, at: c.get('now')() });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action: 'collections.policy_changed', entityType: 'collection_policy', entityId: auth.organization.id, metadata: { version: result.record.version, autoStart: body.autoStart, customStages: body.stages !== null }, requestId: c.get('requestId') });
      const updated = await effectivePolicyOf(store, auth.organization.id);
      return c.json(serializePolicy(updated!), 200);
    },
  );

  // ---- The list and a customer's read ----------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/collections',
      tags: ['Collections'],
      summary: 'The profile’s collections: steps due, active or paused (MUT-2322)',
      description: 'One row per customer and currency, oldest started first, no amounts. `due` may return fewer rows than `limit` with a `nextCursor`: keep reading. Everyone on the profile reads it, accountants too.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { query: ListQuerySchema },
      responses: { 200: { description: 'The rows', content: { 'application/json': { schema: ListSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      const query = c.req.valid('query');
      const state = query.state ?? 'due';
      const page = await store.collectionSequences.list(auth.organization.id, { states: state === 'paused' ? ['PAUSED'] : state === 'case_ready' ? ['ACTIVE', 'PAUSED'] : ['ACTIVE'] }, { limit: parseLimit(query.limit), cursor: query.cursor ? decodeCursor(query.cursor) : null });
      const now = c.get('now')();
      const steps = await store.customerReminders.stepsOf(auth.organization.id, page.items.map((q) => q.id));
      const views = await Promise.all(page.items.map((q) => viewOf(store, auth.organization, policy, q, now, steps.get(q.id) ?? [])));
      const cases = state === 'case_ready' ? await Promise.all(views.map((v) => caseViewOf(store, auth.organization, policy, { customerId: v.sequence.customerId, currency: v.sequence.currency, now, overdue: v.overdue }))) : [];
      const shown = views.filter((v, i) => v.overdue.length > 0 && (state === 'case_ready' ? caseOpenFor(cases[i] ?? null, v.sequence) : state !== 'due' || v.nextStep?.due === true));
      const customers = await Promise.all([...new Set(shown.map((v) => v.sequence.customerId))].map((id) => store.customers.getById(auth.organization.id, id)));
      const names = new Map(customers.flatMap((cu) => (cu ? [[cu.id, cu.name] as const] : [])));
      // MUT-2389: once every step is sent the row shows how far the collection file is (ADR-731).
      const files = await Promise.all(
        shown.map(async (v) => {
          if (v.sequence.state !== 'ACTIVE' || v.nextStep !== null || !v.stages.every((stage) => v.sent.some((s) => s.stage === stage))) return null;
          const view = state === 'case_ready' ? (cases[views.indexOf(v)] ?? null) : await caseViewOf(store, auth.organization, policy, { customerId: v.sequence.customerId, currency: v.sequence.currency, now, overdue: v.overdue });
          return view ? { ready: view.ready, missing: view.checklist.filter((i) => i.state === 'missing').length } : null;
        }),
      );
      const closedFiles = query.cursor ? undefined : await closedFilesOf(auth.organization.id, policy);
      return c.json(
        {
          items: shown.map((v, i) => ({
            sequenceId: v.sequence.id,
            customerId: v.sequence.customerId,
            customerName: names.get(v.sequence.customerId) ?? '',
            currency: v.sequence.currency as Currency,
            state: v.sequence.state as 'ACTIVE' | 'PAUSED',
            stage: v.nextStep?.stage ?? null,
            dueOn: v.nextStep?.dueOn ?? null,
            pauseReason: v.sequence.pauseReason,
            promisedOn: v.sequence.promisedOn,
            level: v.level,
            stages: v.stages,
            sent: v.sent.map((s) => s.stage),
            file: files[i] ?? null,
          })),
          nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
          ...(closedFiles ? { closedFiles } : {}),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/collections',
      tags: ['Collections'],
      summary: 'A customer’s collections, per currency: what is overdue, the sequence, its next step and the contact log (MUT-2322)',
      description: 'Every currency with something overdue or an open sequence. Never a message. Everyone on the profile reads it, accountants too.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'The customer’s collections', content: { 'application/json': { schema: CustomerCollectionsSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      const organization = auth.organization;
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const now = c.get('now')();
      const today = todayIn(organization.timezone, now);
      const [open, overduePage] = await Promise.all([store.collectionSequences.openOf(organization.id, customer.id), store.receivables.list(organization.id, { customerId: customer.id, status: 'OPEN', dueBefore: today }, { limit: 200, cursor: null })]);
      const currencies = [...new Set([...overduePage.items.filter((r) => !r.deletedAt).map((r) => r.currency), ...open.map((q) => q.currency)])].sort();
      const rows = await Promise.all(
        currencies.map(async (currency) => {
          const [items, log] = await Promise.all([overdueItemsOf(store, organization, customer.id, currency, now), store.customerReminders.logOf(organization.id, customer.id, currency)]);
          const sequence = open.find((q) => q.currency === currency) ?? null;
          const view = sequence ? await viewOf(store, organization, policy, sequence, now, log.filter((r) => r.sequenceId === sequence.id)) : null;
          const fileView = await caseViewOf(store, organization, policy, { customerId: customer.id, currency, now, overdue: items, log });
          const evidence = fileView && readsEvidence(auth) ? await store.caseEvidence.listOf(organization.id, customer.id, currency) : null;
          const documents = [...new Map(items.flatMap((i) => (i.document ? [[i.document.id, i.document] as const] : []))).values()];
          return {
            currency: currency as Currency,
            documents: documents.map((d) => ({ id: d.id, docType: d.docType, number: documentNumberLabel(d.docType, d.number) })),
            outstanding: formatMoney({ minor: items.reduce((sum, i) => sum + i.outstandingMinor, 0n), currency: currency as Currency }),
            overdueCount: items.length,
            oldestDueOn: oldestDueOf(items),
            sequence: view ? serializeView(view) : null,
            attempts: log.length,
            contacts: [...log].reverse().slice(0, 20).map(serializeContact),
            case: serializeCase(fileView, currency, evidence),
          };
        }),
      );
      return c.json({ customerId: customer.id, ...levelOf(await store.customers.collectionLevelOf(organization.id, customer.id), policy), levelEditable: isOwner(auth), currencies: rows.filter((r) => r.overdueCount > 0 || r.sequence !== null) }, 200);
    },
  );

  // ---- The customer's level (MUT-2338) -------------------------------------------------------------------------------

  const levelNotAllowed = (auth: Auth) => new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners set how far a customer is chased', { action: 'collections.level', role: auth.firmRole ?? auth.membershipRole ?? 'ACCOUNTANT' });

  /** Writes the level when it changes, with its audit row and `collection_level_set`. */
  async function setLevel(c: Context<AppEnv>, auth: Auth, policy: EffectivePolicy, customer: CustomerRecord, level: CollectionLevel, source: 'page' | 'start') {
    const stored = await store.customers.collectionLevelOf(auth.organization.id, customer.id);
    if (stored === level) return;
    const from = levelOf(stored, policy).level;
    if (!(await store.customers.setCollectionLevel(auth.organization.id, customer.id, level))) throw new ApiError('NOT_FOUND', 'No such customer');
    await store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action: 'collections.level_changed', entityType: 'customer', entityId: customer.id, metadata: { from, to: level }, requestId: c.get('requestId') });
    events.emit('collection_level_set', { level: level.toLowerCase(), source });
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/customers/{customerId}/collections/level',
      tags: ['Collections'],
      summary: 'Set how far a customer is chased: reminders only, or escalate (MUT-2338)',
      description: 'For every currency of the customer, running collections too: lowering stops further steps after the firm one (what was sent stays), raising continues from the next step not sent. No If-Match: the last write wins. Owners and co-owners (403 ROLE_NOT_PERMITTED).',
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema, body: jsonBody(z.object({ level: LevelSchema }).openapi('PutCollectionLevelRequest')) },
      responses: { 200: { description: 'The level now', content: { 'application/json': { schema: CustomerLevelSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      if (!isOwner(auth)) throw levelNotAllowed(auth);
      const customer = await customerOf(auth.organization.id, c.req.valid('param').customerId);
      const { level } = c.req.valid('json');
      await setLevel(c, auth, policy, customer, level, 'page');
      return c.json({ customerId: customer.id, level, levelSource: 'customer' as const }, 200);
    },
  );

  // ---- A sequence's changes --------------------------------------------------------------------------------------------

  const sequenceResponses = { 200: { description: 'The sequence now', content: { 'application/json': { schema: SequenceSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/start',
      tags: ['Collections'],
      summary: 'Start chasing a late customer in one currency (MUT-2322)',
      description: 'Counts the steps from the oldest overdue due day. 409 NOTHING_OVERDUE; 409 SEQUENCE_EXISTS (one open per customer and currency; `details.sequenceId`). Owners, co-owners and bookkeepers. `level` also sets the customer’s level (MUT-2338; owners and co-owners only, 403 ROLE_NOT_PERMITTED).',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, body: { required: false, content: { 'application/json': { schema: z.object({ level: LevelSchema.optional() }).openapi('StartCollectionRequest') } } } },
      responses: { 201: { description: 'Started', content: { 'application/json': { schema: SequenceSchema } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      // The body is optional (older callers send none).
      const level = c.req.header('content-type')?.includes('application/json') ? c.req.valid('json').level : undefined;
      if (level && !isOwner(auth)) throw levelNotAllowed(auth);
      const customer = await customerOf(auth.organization.id, customerId);
      const ctx = changeCtx(c, auth);
      const items = await overdueItemsOf(store, auth.organization, customer.id, currency, ctx.at);
      const oldest = oldestDueOf(items);
      if (oldest === null) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const result = await store.collectionSequences.start({ organizationId: auth.organization.id, customerId: customer.id, currency, anchorOn: oldest, userId: auth.user.id, at: ctx.at });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such customer');
      if (result.kind === 'exists') throw new ApiError('CONFLICT', 'This customer is already being chased in this currency', { reason: 'SEQUENCE_EXISTS', sequenceId: result.record.id });
      // MUT-2338: only once the sequence exists, so a refused start changes nothing.
      if (level) await setLevel(c, auth, policy, customer, level, 'start');
      await auditSequence(ctx, 'collections.sequence_started', result.record, {});
      events.emit('collection_sequence_started', { trigger: 'owner', level: levelOf(await store.customers.collectionLevelOf(auth.organization.id, customer.id), policy).level.toLowerCase() });
      return c.json(await bodyOf(c, auth.organization, policy, result.record), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/pause',
      tags: ['Collections'],
      summary: 'Pause a collection: disputed, promised by a day, a payment plan, or another reason (MUT-2322)',
      description: `PROMISED needs \`promisedOn\` (after today, within ${PROMISE_MAX_DAYS} days): the daily run resumes it the day after, counting from that day. Other reasons stay paused until a person resumes. 404 NO_SEQUENCE; 409 SEQUENCE_NOT_ACTIVE; 409 VERSION_MISMATCH with a stale If-Match. Owners, co-owners and bookkeepers.`,
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema, body: jsonBody(PauseSchema) },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const body = c.req.valid('json');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      if (sequence.state !== 'ACTIVE') throw new ApiError('CONFLICT', 'This collection is not active', { reason: 'SEQUENCE_NOT_ACTIVE' });
      const promisedOn = checkedPromise(body.reason, body.promisedOn ?? null, todayIn(auth.organization.timezone, ctx.at));
      const paused = await pause(ctx, sequence, body.reason, promisedOn);
      return c.json(await bodyOf(c, auth.organization, policy, paused), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/resume',
      tags: ['Collections'],
      summary: 'Resume a paused collection (MUT-2322)',
      description: 'From the next step not yet sent. 404 NO_SEQUENCE; 409 SEQUENCE_NOT_PAUSED; 409 VERSION_MISMATCH. Owners, co-owners and bookkeepers.',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      if (sequence.state !== 'PAUSED') throw new ApiError('CONFLICT', 'This collection is not paused', { reason: 'SEQUENCE_NOT_PAUSED' });
      const result = await applyPatch(ctx, sequence, { state: 'ACTIVE', pausedAt: null, pauseReason: null, promisedOn: null });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await auditSequence(ctx, 'collections.sequence_resumed', result.record, {});
      events.emit('collection_sequence_resumed', { by: 'owner' });
      return c.json(await bodyOf(c, auth.organization, policy, result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/stop',
      tags: ['Collections'],
      summary: 'Stop chasing a customer in one currency (MUT-2322)',
      description: 'Ends the sequence (STOPPED); a new one can be started later. 404 NO_SEQUENCE; 409 VERSION_MISMATCH. Owners, co-owners and bookkeepers. Send an optional `Idempotency-Key` to make a retry safe (MUT-2389): the same key and body replays the first answer and writes nothing; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.',
      security: SESSION_ONLY,
      middleware: [idempotentWhenKeyed(store, 'collections.stop')] as const,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      const steps = (await store.customerReminders.stepsOf(auth.organization.id, [sequence.id])).get(sequence.id) ?? [];
      const ended = await endSequence(ctx, sequence, 'STOPPED', sentStepsOf(steps, auth.organization.timezone));
      if (!ended) throw versionMismatch((await store.collectionSequences.get(auth.organization.id, sequence.id))?.version ?? sequence.version);
      return c.json(await bodyOf(c, auth.organization, policy, ended), 200);
    },
  );

  // ---- Contacts the person logs ----------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/contact-attempts',
      tags: ['Collections'],
      summary: 'Log a call, a meeting or a letter with a late customer (MUT-2322)',
      description: `One contact-log row (who, when, channel, currency; never what was said). Today’s contact, while a step is due, counts as that step (or the one named in \`stage\`, which must be the next: 409 STAGE_NOT_NEXT). \`promisedOn\` pauses the active sequence until that day. Undo today’s through POST /v1/customer-reminders/{reminderId}/undo within 10 seconds. 409 NOTHING_OVERDUE. Owners, co-owners and bookkeepers. Send an optional \`Idempotency-Key\` to make a retry safe (MUT-2389): the same key and body replays the first answer and writes nothing; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.`,
      security: SESSION_ONLY,
      middleware: [idempotentWhenKeyed(store, 'collections.contact_attempt')] as const,
      request: { params: CustomerIdParamSchema, body: jsonBody(ContactAttemptSchema) },
      responses: { 201: { description: 'Logged', content: { 'application/json': { schema: ContactRecordedSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const organization = auth.organization;
      const body = c.req.valid('json');
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const ctx = changeCtx(c, auth);
      const today = todayIn(organization.timezone, ctx.at);
      const on = body.on ?? today;
      if (on > today || on < addDays(today, -CONTACT_BACKDATE_MAX_DAYS)) throw new ApiError('VALIDATION_FAILED', `The day is today or up to ${CONTACT_BACKDATE_MAX_DAYS} days back`, { reason: 'CONTACT_DAY_OUT_OF_RANGE', field: 'on' });
      if (body.registered !== undefined && body.channel !== 'letter') throw new ApiError('VALIDATION_FAILED', 'Only a letter is registered', { reason: 'FIELD_NOT_ALLOWED', field: 'registered' });
      const promisedOn = body.promisedOn === undefined ? null : checkedPromise('PROMISED', body.promisedOn, today);
      const items = await overdueItemsOf(store, organization, customer.id, body.currency, ctx.at);
      if (items.length === 0) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      // A back-dated contact is a record of the past: it is a step only when named (the spacing counts from today).
      const step = body.stage || on === today ? await stepOfSend(store, organization, { customerId: customer.id, currency: body.currency, stage: body.stage ?? null, now: ctx.at }) : null;
      // A back-dated contact sits at noon of its day in the profile's zone (it can no longer be undone).
      const at = on === today ? ctx.at : new Date(startOfLocalDay(organization.timezone, on).getTime() + 12 * 3_600_000);
      const row = await store.customerReminders.record({
        organizationId: organization.id,
        customerId: customer.id,
        userId: auth.user.id,
        at,
        currency: body.currency,
        channel: CONTACT_CHANNEL_OF_WIRE[body.channel]!,
        messageLanguage: 'ar',
        receivableIds: items.map((i) => i.receivable.id),
        ...(body.channel === 'letter' ? { registered: body.registered ?? false } : {}),
        ...(step ? { sequenceId: step.sequence.id, stage: step.stage } : {}),
      });
      if (!row) throw new ApiError('NOT_FOUND', 'No such customer');
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: auth.user.id, action: 'collections.attempt_logged', entityType: 'customer', entityId: customer.id, metadata: { currency: body.currency, channel: body.channel, ...(step ? { stage: step.stage } : {}) }, requestId: c.get('requestId') });
      events.emit('collection_attempt_logged', { channel: body.channel });
      // A promise pauses the active sequence until that day.
      const open = (await store.collectionSequences.openOf(organization.id, customer.id)).find((q) => q.currency === body.currency) ?? null;
      const after = promisedOn !== null && open?.state === 'ACTIVE' ? await pause(ctx, open, 'PROMISED', promisedOn) : open;
      const view = after ? await viewOf(store, organization, policy, after, ctx.at) : null;
      return c.json({ id: row.id, at: row.remindedAt.toISOString(), stage: row.stage, sequence: view ? serializeView(view) : null }, 201);
    },
  );

  // ---- MUT-2323: the collection file (code: "case") ---------------------------------------------------------------

  /** Decimal strings per currency to minor units (422 AMOUNT_INVALID); null stays null. */
  function minorAmounts(amounts: Record<string, string> | null): Record<string, string> | null {
    if (amounts === null) return null;
    return Object.fromEntries(
      Object.entries(amounts).map(([currency, text]) => {
        if (!isSupportedCurrency(currency)) throw new ApiError('VALIDATION_FAILED', 'Unknown currency', { reason: 'CURRENCY_UNSUPPORTED', field: `case.minAmount.${currency}` });
        try {
          const money = parseMoney(text, currency);
          if (money.minor < 0n) throw new Error('negative');
          return [currency, money.minor.toString()];
        } catch {
          throw new ApiError('VALIDATION_FAILED', 'Not an amount', { reason: 'AMOUNT_INVALID', field: `case.minAmount.${currency}` });
        }
      }),
    );
  }

  /** Evidence (files with the customer's personal data): owners, co-owners, bookkeepers and accountants. */
  function readsEvidence(auth: Auth): boolean {
    return auth.access === 'accountant' || canIssueOn(auth.organization, auth.user.id, auth.membershipRole);
  }

  /** Owners and co-owners act, dismiss, and add or remove evidence. */
  async function caseWriter(c: Context<AppEnv>) {
    const g = await gate(c);
    if (!isOwner(g.auth)) throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners act on a collection file', { action: 'collections.case', role: g.auth.firmRole ?? g.auth.membershipRole ?? 'ACCOUNTANT' });
    if (!g.policy.rules.case) throw caseNotAvailable();
    return g;
  }

  const caseNotAvailable = () => new ApiError('NOT_FOUND', 'There is no collection file in this profile’s country', { reason: 'CASE_NOT_AVAILABLE' });

  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }

  function serializeEvidence(e: { evidence: CaseEvidenceRecord; file: AttachmentRecord }) {
    return { id: e.evidence.id, kind: e.evidence.kind, currency: e.evidence.currency as Currency | null, addedAt: e.evidence.createdAt.toISOString(), file: serializeFile(e.file)! };
  }

  function serializeCase(view: CaseView | null, currency: string, evidence: Array<{ evidence: CaseEvidenceRecord; file: AttachmentRecord }> | null) {
    if (!view) return { available: false };
    return {
      available: true,
      ready: view.ready,
      daysOverdue: view.daysOverdue,
      attempts: view.attempts,
      checklist: view.checklist,
      dismissedUntil: view.dismissedUntil,
      actedAt: view.actedAt?.toISOString() ?? null,
      lastExportedAt: view.lastExportedAt?.toISOString() ?? null,
      smallClaimsCeiling: view.smallClaimsCeilingMinor === null ? null : formatMoney({ minor: view.smallClaimsCeilingMinor, currency: currency as Currency }),
      ...(evidence ? { evidence: evidence.map(serializeEvidence) } : {}),
    };
  }

  async function caseBody(c: Context<AppEnv>, auth: Auth, policy: EffectivePolicy, customerId: string, currency: string) {
    const view = await caseViewOf(store, auth.organization, policy, { customerId, currency, now: c.get('now')() });
    return serializeCase(view, currency, readsEvidence(auth) ? await store.caseEvidence.listOf(auth.organization.id, customerId, currency) : null);
  }

  const caseAudit = (c: Context<AppEnv>, auth: Auth, action: string, entityId: string, metadata: Record<string, string | number>) =>
    store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action, entityType: 'collection_case', entityId, metadata, requestId: c.get('requestId') });

  const caseResponses = { 200: { description: 'The collection file now', content: { 'application/json': { schema: CaseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/case/act',
      tags: ['Collections'],
      summary: 'Take a collection file further: chasing ends (MUT-2323)',
      description: 'Records that the owner took it to a lawyer or the court; the open sequence ends (CASE). Reopen = start a new sequence. 409 NOTHING_OVERDUE. 404 CASE_NOT_AVAILABLE where the country has no collection file. Owners and co-owners (403 ROLE_NOT_PERMITTED). Send an optional `Idempotency-Key` to make a retry safe (MUT-2389): the same key and body replays the first answer and writes nothing; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.',
      security: SESSION_ONLY,
      middleware: [idempotentWhenKeyed(store, 'collections.case_act')] as const,
      request: { params: CurrencyParamSchema },
      responses: caseResponses,
    }),
    async (c) => {
      const { auth, policy } = await caseWriter(c);
      const { customerId, currency } = c.req.valid('param');
      const customer = await customerOf(auth.organization.id, customerId);
      const ctx = changeCtx(c, auth);
      if ((await overdueItemsOf(store, auth.organization, customer.id, currency, ctx.at)).length === 0) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const row = await store.collectionCases.set({ organizationId: auth.organization.id, customerId: customer.id, currency, patch: { actedAt: ctx.at, actedByUserId: auth.user.id, dismissedAt: null, dismissedUntil: null, dismissedByUserId: null }, at: ctx.at });
      const open = (await store.collectionSequences.openOf(auth.organization.id, customer.id)).find((q) => q.currency === currency);
      if (open) {
        const steps = (await store.customerReminders.stepsOf(auth.organization.id, [open.id])).get(open.id) ?? [];
        await endSequence(ctx, open, 'CASE', sentStepsOf(steps, auth.organization.timezone));
      }
      await caseAudit(c, auth, 'collections.case_acted', row.id, { currency });
      events.emit('collection_case_acted', {});
      return c.json(await caseBody(c, auth, policy, customer.id, currency), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/case/dismiss',
      tags: ['Collections'],
      summary: 'Dismiss a collection file for some days (MUT-2323)',
      description: `Off Home and the ready list until \`days\` from today (1–${DISMISS_MAX_DAYS}); it comes back on that day if still ready. Owners and co-owners.`,
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, body: jsonBody(z.object({ days: z.number().int().min(1).max(DISMISS_MAX_DAYS) }).openapi('DismissCollectionFileRequest')) },
      responses: caseResponses,
    }),
    async (c) => {
      const { auth, policy } = await caseWriter(c);
      const { customerId, currency } = c.req.valid('param');
      const { days } = c.req.valid('json');
      const customer = await customerOf(auth.organization.id, customerId);
      const at = c.get('now')();
      const row = await store.collectionCases.set({ organizationId: auth.organization.id, customerId: customer.id, currency, patch: { dismissedAt: at, dismissedUntil: addDays(todayIn(auth.organization.timezone, at), days), dismissedByUserId: auth.user.id }, at });
      await caseAudit(c, auth, 'collections.case_dismissed', row.id, { currency, days });
      events.emit('collection_case_dismissed', { days });
      return c.json(await caseBody(c, auth, policy, customer.id, currency), 200);
    },
  );

  const EvidenceParamSchema = CurrencyParamSchema.extend({ evidenceId: z.string().uuid() });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/case/evidence/upload',
      tags: ['Collections'],
      summary: 'Start an evidence file upload for a collection file (MUT-2323)',
      description: 'PDF, JPEG, PNG or HEIC up to 15 MB. PUT the bytes to upload.url, then POST …/case/evidence/{evidenceId}/complete. `forAllCurrencies`: it counts in every currency (an agreement usually does). Private: never shared by a link. Owners and co-owners.',
      security: SESSION_ONLY,
      request: {
        params: CurrencyParamSchema,
        body: jsonBody(z.object({ kind: z.enum(CASE_EVIDENCE_KINDS), filename: z.string().min(1).max(200), mimeType: z.string().max(100), sizeBytes: z.number().int(), forAllCurrencies: z.boolean().optional() }).openapi('CollectionEvidenceUploadRequest')),
      },
      responses: {
        201: { description: 'Started', content: { 'application/json': { schema: z.object({ evidenceId: z.string().uuid(), upload: z.object({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expiresAt: z.string().datetime() }) }).openapi('CollectionEvidenceUpload') } } },
        ...notFoundResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { auth, policy } = await caseWriter(c);
      const s = storage();
      const { customerId, currency } = c.req.valid('param');
      const body = c.req.valid('json');
      const customer = await customerOf(auth.organization.id, customerId);
      if (!policy.rules.case!.evidenceKinds.includes(body.kind)) throw new ApiError('VALIDATION_FAILED', 'This kind is not offered', { reason: 'EVIDENCE_KIND_UNSUPPORTED', field: 'kind' });
      const check = checkPaperFile(body);
      if (!check.ok) throw new ApiError('VALIDATION_FAILED', `Upload refused: ${check.reason}`, { reason: check.reason });
      const now = c.get('now')();
      const attachmentId = randomUUID();
      const { evidence, file } = await store.caseEvidence.start({ id: randomUUID(), attachmentId, organizationId: auth.organization.id, customerId: customer.id, currency: body.forAllCurrencies ? null : currency, kind: body.kind, filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: caseEvidenceStorageKey(auth.organization.id, attachmentId), userId: auth.user.id, requestId: c.get('requestId') ?? null, at: now });
      const upload = await s.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: options.uploadTtlSeconds ?? 900, now });
      return c.json({ evidenceId: evidence.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/complete',
      tags: ['Collections'],
      summary: 'Finish an evidence file upload (MUT-2323)',
      description: 'Verifies the object (422 UPLOAD_INCOMPLETE or UPLOAD_MISMATCH, its first bytes against the declared type) and queues its scan; it counts once clean. Idempotent. Owners and co-owners.',
      security: SESSION_ONLY,
      request: { params: EvidenceParamSchema },
      responses: { 200: { description: 'Uploaded', content: { 'application/json': { schema: EvidenceSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth } = await caseWriter(c);
      const { customerId, evidenceId } = c.req.valid('param');
      const found = await store.caseEvidence.get(auth.organization.id, evidenceId);
      if (!found || found.evidence.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such evidence');
      if (found.file.status === 'READY') return c.json(serializeEvidence(found), 200);
      const { generation } = await verifyUploadedObject(storage(), found.file);
      const file = await store.caseEvidence.completeFile(auth.organization.id, evidenceId, c.get('now')(), generation);
      if (!file) throw new ApiError('NOT_FOUND', 'No such evidence');
      await caseAudit(c, auth, 'collections.evidence_added', found.evidence.id, { currency: found.evidence.currency ?? 'ALL', kind: found.evidence.kind });
      events.emit('collection_evidence_added', { kind: found.evidence.kind.toLowerCase() });
      return c.json(serializeEvidence({ evidence: found.evidence, file }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}',
      tags: ['Collections'],
      summary: 'Remove an evidence file (MUT-2323)',
      description: 'It stops counting at once; the file is deleted after 30 days by the daily run. Owners and co-owners.',
      security: SESSION_ONLY,
      request: { params: EvidenceParamSchema },
      responses: { 204: { description: 'Removed' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth } = await caseWriter(c);
      const { customerId, evidenceId } = c.req.valid('param');
      const found = await store.caseEvidence.get(auth.organization.id, evidenceId);
      if (!found || found.evidence.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such evidence');
      await store.caseEvidence.remove({ organizationId: auth.organization.id, id: evidenceId, at: c.get('now')() });
      await caseAudit(c, auth, 'collections.evidence_removed', evidenceId, { currency: found.evidence.currency ?? 'ALL', kind: found.evidence.kind });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/file',
      tags: ['Collections'],
      summary: 'Open an evidence file (MUT-2323)',
      description: 'A signed link for 120 seconds, once scanned and clean (409 FILE_NOT_READY before). Owners, co-owners, bookkeepers and accountants.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { params: EvidenceParamSchema },
      responses: { 200: { description: 'The link', content: { 'application/json': { schema: z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('CollectionEvidenceDownload') } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      if (!policy.rules.case) throw caseNotAvailable();
      if (!readsEvidence(auth)) throw notOwner();
      const { customerId, evidenceId } = c.req.valid('param');
      const found = await store.caseEvidence.get(auth.organization.id, evidenceId);
      if (!found || found.evidence.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such evidence');
      return c.json(await signedFile(storage(), found.file, c.get('now')()), 200);
    },
  );

  // ---- MUT-2333: the case file (ZIP) and the printed letter ----------------------------------------------------------

  const LanguageQuerySchema = z.enum(DOCUMENT_LANGUAGES);
  const tooLarge = (details: Record<string, string | number>) => new ApiError('PAYLOAD_TOO_LARGE', 'This collection file is too large to download in one file', { reason: 'CASE_FILE_TOO_LARGE', ...details });
  const evidenceBucket = (n: number) => (n === 0 ? 'none' : n <= 2 ? 'one_two' : 'three_plus');

  /** A signed view copy of an issued document (as GET /v1/issued-documents/{id}/pdf makes it); never an unsigned one. */
  async function signedCopyOf(doc: IssuedDocumentRecord, now: Date): Promise<Uint8Array> {
    const pdfs = options.issuedPdf;
    if (!pdfs?.sign) throw new ApiError('SIGNING_NOT_CONFIGURED', 'Signed documents are not available on this server yet');
    const original = doc.originalId ? await store.issuing.getById(doc.organizationId, doc.originalId) : null;
    const bytes = await renderIssuedWithLogo(store, pdfs, pdfs.render, doc, { mark: 'COPY', originalNumber: original ? documentNumberLabel(original.docType, original.number) : null });
    try {
      return await pdfs.sign(doc, bytes, now);
    } catch (error) {
      pdfs.signingFailed?.({ organizationId: doc.organizationId, documentId: doc.id, error });
      throw new ApiError('SIGNING_UNAVAILABLE', 'A document could not be signed, so the file was not made. Try again shortly.');
    }
  }

  /** The client statement in this currency, the ledger card's own build (asked today, no period): for the client. */
  async function statementPdfOf(organization: Organization, customer: CustomerRecord, currency: Currency, language: DocumentLanguage, now: Date): Promise<Uint8Array> {
    const view: StatementView = { asOf: todayIn(organization.timezone, now), timezone: organization.timezone, from: null, to: null, projectId: null };
    const sources = await store.receivables.statementSources(organization.id, customer.id, currency);
    const page = buildStatement(sources, view, { limit: MAX_STATEMENT_PDF_LINES + 1, cursor: null });
    if (page.lines.length > MAX_STATEMENT_PDF_LINES) throw tooLarge({ part: 'statement' });
    const issuer = await store.issuing.getIssuer(organization.id);
    return renderStatementPdf({ layout: 'CLIENT', language, currency, view, page, customer, organizationName: organization.name, issuer, logo: null, note: null, qrUrl: null, printedAt: now, lookV2: options.statementLookV2 === true });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/case-file',
      tags: ['Collections'],
      summary: 'Download the collection file: summary, statement, documents and evidence in one ZIP (MUT-2333)',
      description: `Streams \`case-<customer id prefix>-<currency>.zip\`: \`case-summary.pdf\` (the parties, what is owed in this currency, the contact log, the checklist), \`statement.pdf\`, a signed copy of each overdue entry's issued document under \`documents/\`, and the evidence files scanned clean under \`evidence/\`. Never stored. At most ${CASE_FILE_LIMITS.maxFiles} files and 40 MB (413 PAYLOAD_TOO_LARGE, reason CASE_FILE_TOO_LARGE); ${CASE_FILE_POLICY.perUserPerHour} per person per hour (429). 409 NOTHING_OVERDUE. 503 SIGNING_NOT_CONFIGURED or SIGNING_UNAVAILABLE when a document cannot be signed. Owners and co-owners (403 for others, accountants too). POST: it records the export.`,
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, query: z.object({ language: LanguageQuerySchema.optional().openapi({ description: 'The PDFs’ language. Default: ar.' }) }) },
      responses: { 200: { description: 'The ZIP', content: { 'application/zip': { schema: z.string().openapi({ format: 'binary' }) } } }, 413: { description: 'CASE_FILE_TOO_LARGE', content: { 'application/json': { schema: ErrorEnvelopeSchema } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await caseWriter(c);
      const organization = auth.organization;
      const { customerId, currency } = c.req.valid('param');
      const language: DocumentLanguage = c.req.valid('query').language ?? 'ar';
      const customer = await customerOf(organization.id, customerId);
      const now = c.get('now')();
      const limits = options.caseFileLimits ?? CASE_FILE_LIMITS;
      if (options.caseFileLimiter) {
        const budget = await options.caseFileLimiter.check(`case-file:${auth.user.id}`, now);
        if (!budget.allowed) {
          c.header('Retry-After', String(budget.retryAfterSeconds));
          throw new ApiError('RATE_LIMITED', 'Too many collection files; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
        }
      }
      const [overdue, log, evidence] = await Promise.all([overdueItemsOf(store, organization, customer.id, currency, now), store.customerReminders.logOf(organization.id, customer.id, currency), store.caseEvidence.listOf(organization.id, customer.id, currency)]);
      if (overdue.length === 0) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const file = await caseViewOf(store, organization, policy, { customerId: customer.id, currency, now, overdue, log });
      if (!file) throw caseNotAvailable();
      const clean = evidence.filter((e) => e.file.status === 'READY' && e.file.scanStatus === 'CLEAN');
      const documents = [...new Map(overdue.flatMap((i) => (i.document ? [[i.document.id, i.document] as const] : []))).values()];
      // The limits from what is known before anything is made: the files, then the bytes once the PDFs exist.
      const fileCount = 2 + documents.length + clean.length;
      if (fileCount > limits.maxFiles) throw tooLarge({ files: fileCount, maxFiles: limits.maxFiles });
      const evidenceBytes = clean.reduce((sum, e) => sum + e.file.sizeBytes, 0);
      if (evidenceBytes > limits.maxBytes) throw tooLarge({ maxBytes: limits.maxBytes });
      const issuer = await store.issuing.getIssuer(organization.id);
      const summary = await (options.renderCaseSummary ?? renderCaseSummaryPdf)(caseSummaryModel({ language, currency: currency as Currency, organizationName: organization.name, timezone: organization.timezone, issuer, customer, overdue, log, file, printedAt: now }));
      const statement = await statementPdfOf(organization, customer, currency as Currency, language, now);
      const docs: Array<{ name: string; bytes: Uint8Array }> = [];
      for (const d of documents) {
        const doc = await store.issuing.getById(organization.id, d.id);
        if (doc) docs.push({ name: `documents/${doc.docType.toLowerCase()}-${doc.number}.pdf`, bytes: await signedCopyOf(doc, now) });
      }
      const madeBytes = summary.byteLength + statement.byteLength + docs.reduce((sum, d) => sum + d.bytes.byteLength, 0);
      if (madeBytes + evidenceBytes > limits.maxBytes) throw tooLarge({ maxBytes: limits.maxBytes });
      const s = clean.length > 0 ? storage() : null;
      const entries: CaseFileEntry[] = [
        { name: 'case-summary.pdf', bytes: summary, deflate: false, mtime: now },
        { name: 'statement.pdf', bytes: statement, deflate: false, mtime: now },
        ...docs.map((d) => ({ name: d.name, bytes: d.bytes, deflate: false, mtime: now })),
        ...clean.map((e, i) => ({ name: safeEntryName('evidence', i, e.evidence.kind.toLowerCase(), e.file.filename), open: () => s!.read(e.file.storageKey, e.file.objectGeneration ?? null), deflate: false, mtime: e.evidence.createdAt })),
      ];
      const row = await store.collectionCases.set({ organizationId: organization.id, customerId: customer.id, currency, patch: { lastExportedAt: now }, at: now });
      await caseAudit(c, auth, 'collections.case_exported', row.id, { currency });
      events.emit('collection_case_exported', { evidence_bucket: evidenceBucket(clean.length), language });
      const requestId = c.get('requestId');
      const body = pullStream(caseFileZip(entries, (missing) => logger?.error({ requestId, organizationId: organization.id, missing }, 'collection file: evidence missing from the bucket')), {
        onError: (error) => logger?.error({ err: error, requestId }, 'collection file failed mid-stream'),
      });
      // ASCII only: the customer's short id, never their name.
      return c.body(body, 200, { 'content-type': ZIP_MIME, 'content-disposition': `attachment; filename="case-${customer.id.slice(0, 8)}-${currency}.zip"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/collections/{currency}/letter',
      tags: ['Collections'],
      summary: 'The final or pre-legal step as a printed letter (MUT-2333)',
      description: 'A PDF on the business’s letterhead: the date, the customer, the step’s wording with the amount owed in this currency, the oldest due day and the pay-by day (today plus the step’s days), and room for a signature. No statement link (paper). Records nothing: log the letter as a contact when it is sent. 409 NOTHING_OVERDUE; 409 STAGE_NOT_IN_POLICY when the profile’s steps or the customer’s level (MUT-2338) leave it out. Owners, co-owners and bookkeepers.',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, query: z.object({ stage: z.enum(['final', 'prelegal']), language: LanguageQuerySchema.optional() }) },
      responses: { 200: { description: 'The letter', content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const organization = auth.organization;
      const { customerId, currency } = c.req.valid('param');
      const { stage, language: asked } = c.req.valid('query');
      const language: DocumentLanguage = asked ?? 'ar';
      const customer = await customerOf(organization.id, customerId);
      const now = c.get('now')();
      const rule = stagesForLevel(levelOf(await store.customers.collectionLevelOf(organization.id, customer.id), policy).level, policy.stages).find((s) => s.key === stage);
      if (!rule) throw new ApiError('CONFLICT', 'This customer’s steps leave this one out', { reason: 'STAGE_NOT_IN_POLICY' });
      const overdue = await overdueItemsOf(store, organization, customer.id, currency, now);
      const oldest = oldestDueOf(overdue);
      if (oldest === null) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const issuer = await store.issuing.getIssuer(organization.id);
      const business = businessOf({ issuer, language, organizationName: organization.name });
      const today = todayIn(organization.timezone, now);
      const template = LETTER_TEMPLATES[language][stage];
      const values = {
        first: customer.contactName?.trim() || customer.name,
        business: business.name,
        amount: withSign(overdue.reduce((sum, i) => sum + i.outstandingMinor, 0n), currency as Currency, language),
        due: longDate(oldest, language),
        deadline: longDate(addDays(today, rule.deadlineDays ?? 0), language),
      };
      const bytes = await (options.renderLetter ?? renderLetterPdf)({
        language,
        rtl: language !== 'en',
        business,
        date: longDate(today, language),
        recipient: { name: customer.name, address: customer.address?.trim() || null },
        subject: template.subject ? { label: LETTER_SUBJECT_LABEL[language], text: template.subject } : null,
        body: fill(template.body, values),
        signature: LETTER_SIGNATURE_LABEL[language],
      });
      await caseAudit(c, auth, 'collections.letter_printed', customer.id, { currency, stage });
      events.emit('collection_letter_printed', { stage, language });
      return c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="letter-${stage}.pdf"`, 'cache-control': 'no-store' });
    },
  );

  /** A promise day after today and within PROMISE_MAX_DAYS; only with PROMISED (422 otherwise). */
  function checkedPromise(reason: (typeof COLLECTION_PAUSE_REASONS)[number], promisedOn: IsoDate | null, today: IsoDate): IsoDate | null {
    if (reason !== 'PROMISED') {
      if (promisedOn !== null) throw new ApiError('VALIDATION_FAILED', 'Only a promise has a day', { reason: 'FIELD_NOT_ALLOWED', field: 'promisedOn' });
      return null;
    }
    if (promisedOn === null) throw new ApiError('VALIDATION_FAILED', 'Say the day they promised to pay', { reason: 'REQUIRED', field: 'promisedOn' });
    if (promisedOn <= today || promisedOn > addDays(today, PROMISE_MAX_DAYS)) throw new ApiError('VALIDATION_FAILED', `The promised day is after today and within ${PROMISE_MAX_DAYS} days`, { reason: 'PROMISE_OUT_OF_RANGE', field: 'promisedOn' });
    return promisedOn;
  }

  async function pause(ctx: ChangeContext, sequence: CollectionSequenceRecord, reason: (typeof COLLECTION_PAUSE_REASONS)[number], promisedOn: IsoDate | null): Promise<CollectionSequenceRecord> {
    const result = await applyPatch(ctx, sequence, { state: 'PAUSED', pausedAt: ctx.at, pauseReason: reason, promisedOn });
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
    if (result.kind === 'stale') throw versionMismatch(result.record.version);
    await auditSequence(ctx, 'collections.sequence_paused', result.record, { reason });
    events.emit('collection_sequence_paused', { reason: reason.toLowerCase() });
    return result.record;
  }

  return app;
}
