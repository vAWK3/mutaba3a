import { z } from '@hono/zod-openapi';
import { SUPPORT_BODY_MAX } from '../support/service.js';
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from '../support/priority.js';
import { SUPPORT_CHANNELS, SUPPORT_OUTCOMES, SUPPORT_STATUSES } from '../support/records.js';
import { SUPPORT_REPLY_NAMES, SUPPORT_RETENTION_FLOOR_MONTHS } from '../support/settings.js';

/** MUT-1240 (epic MUT-1238, ADR-470): the support desk's request and response shapes. */
const Category = z.enum(SUPPORT_CATEGORIES).openapi('SupportCategory');
const Priority = z.enum(SUPPORT_PRIORITIES).openapi('SupportPriority');
const Status = z.enum(SUPPORT_STATUSES).openapi('SupportStatus');
const Outcome = z.enum(SUPPORT_OUTCOMES).openapi('SupportOutcome');
const Channel = z.enum(SUPPORT_CHANNELS).openapi('SupportChannel');
const Iso = z.string().datetime();
const Locale = z.enum(['ar', 'en', 'he']);

/** Plain text, 1 to 5,000 characters after trimming. Never HTML: every surface renders it as text. */
export const SupportBodySchema = z.string().trim().min(1).max(SUPPORT_BODY_MAX).openapi({ description: 'Plain text; rendered as text everywhere, never as HTML.' });

const ContextInput = z
  .record(z.string(), z.unknown())
  .nullable()
  .optional()
  .openapi({
    description:
      'The context pack (allow-list): platform (web|ios|android), appVersion, route, screen, lastErrorId, lastRequestIds (max 5), guideId, feature. Unknown keys are dropped and strings cut to 200 characters; plan and locale are set by the server. null = the person removed the line.',
  });

export const SupportThreadIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });
export const SupportSavedReplyIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });

export const CreateSupportThreadRequestSchema = z
  .object({
    category: Category,
    body: SupportBodySchema,
    context: ContextInput,
    profileId: z.string().uuid().optional().openapi({ description: 'The profile the person asked from; must be one of theirs (404 otherwise).' }),
    channel: z.enum(['ios', 'android']).optional().openapi({ description: 'The phone app says which store it came from; ignored for the portal (web).' }),
  })
  .openapi('CreateSupportThreadRequest');

export const PublicSupportRequestSchema = z
  .object({
    email: z.string().trim().email().max(254),
    category: Category,
    body: SupportBodySchema,
    locale: Locale.optional(),
    context: ContextInput,
    turnstileToken: z.string().min(1).max(2048),
  })
  .openapi('PublicSupportRequest');

export const SupportMessageRequestSchema = z.object({ body: SupportBodySchema }).openapi('SupportMessageRequest');

const PersonMessage = z.object({
  id: z.string().uuid(),
  from: z.enum(['you', 'staff', 'system']),
  staffName: z.string().nullable().openapi({ description: 'The staff member’s name; null under the team reply name (the default).' }),
  fromTeam: z.boolean().openapi({ description: 'A staff message to show with the client’s own team label («دعم MTB3A», "MTB3A support", «התמיכה של MTB3A»); no staff name is sent.' }),
  body: z.string(),
  createdAt: Iso,
});

const PersonThreadSummary = {
  id: z.string().uuid(),
  category: Category,
  status: Status,
  replyBy: Iso,
  firstReplyAt: Iso.nullable(),
  lastMessageAt: Iso,
  unread: z.boolean().openapi({ description: 'A staff reply came after the person last opened the thread.' }),
  createdAt: Iso,
};

export const PersonSupportThreadListSchema = z
  .object({ threads: z.array(z.object({ ...PersonThreadSummary, preview: z.string() })), nextCursor: z.string().nullable() })
  .openapi('PersonSupportThreadList');

export const PersonSupportThreadSchema = z.object({ ...PersonThreadSummary, messages: z.array(PersonMessage) }).openapi('PersonSupportThread');

export const PublicSupportResponseSchema = z.object({ received: z.literal(true), replyBy: Iso }).openapi('PublicSupportResponse');

const OperatorThreadSummary = {
  id: z.string().uuid(),
  category: Category,
  priority: Priority,
  status: Status,
  outcome: Outcome.nullable(),
  channel: Channel,
  ownerId: z.string().uuid().nullable(),
  ownerName: z.string().nullable(),
  requester: z.object({ kind: z.enum(['account', 'email']), userId: z.string().uuid().nullable(), email: z.string().nullable(), name: z.string().nullable() }),
  locale: Locale,
  replyBy: Iso,
  dueState: z.enum(['on_time', 'due_soon', 'late']).nullable().openapi({ description: 'For open threads only; null otherwise.' }),
  firstReplyAt: Iso.nullable(),
  lastMessageAt: Iso,
  incidentLink: z.string().nullable(),
  unverifiedSender: z.boolean().openapi({ description: 'MUT-1242: opened by mail whose sender did not match the thread its reply address belongs to. Additive since 1.330.0-mut1242.' }),
  createdAt: Iso,
};

export const OperatorSupportQueueSchema = z.object({ threads: z.array(z.object(OperatorThreadSummary)), nextCursor: z.string().nullable() }).openapi('OperatorSupportQueue');

export const OperatorSupportThreadSchema = z
  .object({
    ...OperatorThreadSummary,
    context: z.record(z.string(), z.unknown()).nullable(),
    account: z
      .object({ plan: z.string(), createdAt: Iso, profileCount: z.number().int() })
      .nullable()
      .openapi({ description: 'The requester’s account in brief: no money, no customer names. Null for a signed-out ask.' }),
    messages: z.array(
      z.object({ id: z.string().uuid(), authorKind: z.enum(['person', 'staff', 'system']), authorName: z.string().nullable(), kind: z.enum(['message', 'reply', 'note']), body: z.string(), draftUsed: z.boolean(), createdAt: Iso }),
    ),
  })
  .openapi('OperatorSupportThread');

export const OperatorSupportQueueQuerySchema = z.object({
  filter: z.enum(['all', 'mine', 'unassigned', 'p1']).optional().openapi({ description: 'Default all.' }),
  status: z.enum(['active', 'open', 'waiting_on_person', 'closed']).optional().openapi({ description: 'Default active (open and waiting on the person).' }),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(200).optional(),
});

export const OperatorSupportMessageRequestSchema = z
  .object({ kind: z.enum(['reply', 'note']), body: SupportBodySchema, draftUsed: z.boolean().optional().openapi({ description: 'The reply started from an AI draft (MUT-1244).' }) })
  .openapi('OperatorSupportMessageRequest');

export const OperatorSupportAssignRequestSchema = z.object({ ownerId: z.string().uuid().nullable().openapi({ description: 'An operator, or null to unassign.' }) }).openapi('OperatorSupportAssignRequest');
export const OperatorSupportStatusRequestSchema = z.object({ status: Status, outcome: Outcome.optional() }).openapi('OperatorSupportStatusRequest');
export const OperatorSupportPriorityRequestSchema = z.object({ priority: Priority }).openapi('OperatorSupportPriorityRequest');

const SavedReplyBody = z.object({ ar: z.string().max(SUPPORT_BODY_MAX).optional(), en: z.string().max(SUPPORT_BODY_MAX).optional(), he: z.string().max(SUPPORT_BODY_MAX).optional() });
export const SupportSavedReplySchema = z.object({ id: z.string().uuid(), title: z.string(), body: SavedReplyBody, createdAt: Iso, updatedAt: Iso }).openapi('SupportSavedReply');
export const SupportSavedReplyListSchema = z.object({ replies: z.array(SupportSavedReplySchema) }).openapi('SupportSavedReplyList');
export const CreateSupportSavedReplyRequestSchema = z
  .object({ title: z.string().trim().min(1).max(120), body: SavedReplyBody.refine((b) => Object.values(b).some((v) => (v ?? '').trim().length > 0), 'Write the reply in at least one language') })
  .openapi('CreateSupportSavedReplyRequest');

const minuteOfDay = z.number().int().min(0).max(24 * 60);
export const SupportSettingsSchema = z
  .object({
    timezone: z.string().min(1).max(64),
    workingDays: z.array(z.number().int().min(0).max(6)).openapi({ description: '0 = Sunday … 6 = Saturday.' }),
    startMinute: minuteOfDay,
    endMinute: minuteOfDay,
    holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(366),
    replyName: z.enum(SUPPORT_REPLY_NAMES).openapi({ description: '`team` (default): people see the team’s name on every staff reply; `first_name` / `full_name`: the staff member’s.' }),
    retentionMonths: z.number().int().min(SUPPORT_RETENTION_FLOOR_MONTHS).max(120).openapi({ description: `Threads are kept this many months after their last message (default 24, at least ${SUPPORT_RETENTION_FLOOR_MONTHS}).` }),
    screenshotRetentionMonths: z.number().int().min(1).max(120).openapi({ description: 'Screenshots on a thread are kept this many months (default 12).' }),
    hourlyCostMinor: z.number().int().min(0).max(10_000_000),
    updatedAt: Iso.nullable(),
  })
  .openapi('SupportSettings');

export const SupportSettingsRequestSchema = SupportSettingsSchema.omit({ updatedAt: true })
  .refine((s) => s.endMinute > s.startMinute, { message: 'The day must end after it starts', path: ['endMinute'] })
  .refine((s) => new Set(s.workingDays).size > 0, { message: 'Choose at least one working day', path: ['workingDays'] })
  .refine((s) => isTimeZone(s.timezone), { message: 'Unknown time zone', path: ['timezone'] })
  .openapi('SupportSettingsRequest');

export const SupportNameRequestSchema = z.object({ supportName: z.string().trim().max(80).nullable() }).openapi('SupportNameRequest');
export const SupportNameSchema = z
  .object({ supportName: z.string().nullable(), shownAs: z.string().nullable().openapi({ description: 'What people see on my replies; null under the team reply name (they see the team).' }) })
  .openapi('SupportName');

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** MUT-1244 (ADR-471): an AI draft for staff to edit and send; never sent on its own. A refusal has no text. */
export const SupportDraftSchema = z
  .object({
    text: z.string().nullable(),
    sources: z.array(z.object({ guideId: z.string(), title: z.string() })),
    refused: z.enum(['money_amount', 'tax_advice', 'refund', 'account_change', 'legal', 'no_source']).nullable(),
    locale: z.enum(['ar', 'en', 'he']),
  })
  .openapi('SupportDraft');

/** MUT-1246 (ADR-478): the support numbers. Counts, percentages and minutes only: no message text, no name, no address. */
const LocalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const SupportMetricsQuerySchema = z.object({
  from: LocalDate.optional().openapi({ param: { name: 'from', in: 'query' }, description: 'First local day (the desk’s time zone), included. Default: 27 days before `to`.' }),
  to: LocalDate.optional().openapi({ param: { name: 'to', in: 'query' }, description: 'Last local day, included. Default: today.' }),
});

export const SupportMetricsSchema = z
  .object({
    from: LocalDate,
    to: LocalDate,
    timezone: z.string(),
    opened: z.object({
      total: z.number().int(),
      byChannel: z.record(Channel, z.number().int()),
      byCategory: z.record(Category, z.number().int()),
    }),
    firstReply: z.object({
      measured: z.number().int().openapi({ description: 'Threads opened in the range that were answered or are past their reply-by time.' }),
      withinPromise: z.number().int(),
      withinPromisePercent: z.number().int().nullable(),
    }),
    p1MedianFirstReplyWorkingMinutes: z.number().int().nullable(),
    p1Answered: z.number().int(),
    outcomes: z.record(Outcome, z.number().int()).openapi({ description: 'Threads closed in the range, by outcome.' }),
    topCategories: z.array(z.object({ category: Category, count: z.number().int() })).max(10),
    activeCustomerMonths: z.number().openapi({ description: 'Active customers (payers holding a usage counter, as Operator › Usage counts them) summed over the range’s months, each weighted by its days in the range.' }),
    threadsPerActiveCustomerPerMonth: z.number().nullable(),
    staff: z.object({
      replies: z.number().int(),
      minutesPerReply: z.number().int().openapi({ description: 'A fixed 10 until time tracking exists.' }),
      minutes: z.number().int(),
      basis: z.literal('fixed_per_reply'),
      hourlyCostMinor: z.number().int(),
      costPerActiveCustomerMinor: z.number().int().nullable().openapi({ description: 'Agorot per active customer per month.' }),
    }),
  })
  .openapi('SupportMetrics');

/** What the weekly job did: the week it covered and how many operators it mailed. */
export const SupportWeeklySummarySchema = z.object({ from: LocalDate, to: LocalDate, operators: z.number().int(), sent: z.number().int() }).openapi('SupportWeeklySummary');
