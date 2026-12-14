import { z } from '@hono/zod-openapi';
import { SUPPORT_BODY_MAX } from '../support/service.js';
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from '../support/priority.js';
import { SUPPORT_CALL_KINDS, SUPPORT_CALL_OUTCOMES, SUPPORT_CALL_STATUSES, SUPPORT_CHANNELS, SUPPORT_OUTCOMES, SUPPORT_STATUSES } from '../support/records.js';
import { SUPPORT_REPLY_NAMES, SUPPORT_RETENTION_FLOOR_MONTHS } from '../support/settings.js';
import { CALL_LINK_MAX, CALL_NOTE_MAX, CALL_SLOTS_MAX } from '../support/calls.js';
import { SUPPORTED_CURRENCIES } from '../money.js';

/** MUT-1240 (epic MUT-1238, ADR-470): the support desk's request and response shapes. */
const Category = z.enum(SUPPORT_CATEGORIES).openapi('SupportCategory');
const Priority = z.enum(SUPPORT_PRIORITIES).openapi('SupportPriority');
const Status = z.enum(SUPPORT_STATUSES).openapi('SupportStatus');
const Outcome = z.enum(SUPPORT_OUTCOMES).openapi('SupportOutcome');
const Channel = z.enum(SUPPORT_CHANNELS).openapi('SupportChannel');
const Iso = z.string().datetime();
const Locale = z.enum(['ar', 'en', 'he']);
const CallKind = z.enum(SUPPORT_CALL_KINDS).openapi('SupportCallKind');
const CallStatus = z.enum(SUPPORT_CALL_STATUSES).openapi('SupportCallStatus');

/**
 * MUT-1245 (ADR-500): a call as the person sees it. Online and callback only (an on-site quote is never shown). `slots`
 * are a callback's offered times; `slotAt` the booked one; `phone` the number confirmed, or while `offered` the account's
 * own to start from; `link` an online call's booking page. Additive since 1.366.0-mut1245.
 */
export const PersonSupportCallSchema = z
  .object({
    id: z.string().uuid(),
    messageId: z.string().uuid().nullable(),
    kind: z.enum(['online', 'callback']),
    status: CallStatus,
    link: z.string().nullable(),
    slots: z.array(Iso),
    slotAt: Iso.nullable(),
    phone: z.string().nullable(),
  })
  .openapi('PersonSupportCall');

/** MUT-1245: a call as operators see it, the person's phone and an on-site quote (minor units, its currency) included. */
export const OperatorSupportCallSchema = z
  .object({
    id: z.string().uuid(),
    messageId: z.string().uuid().nullable(),
    kind: CallKind,
    status: CallStatus,
    link: z.string().nullable(),
    slots: z.array(Iso),
    slotAt: Iso.nullable(),
    pickedAt: Iso.nullable(),
    phone: z.string().nullable(),
    quoteMinor: z.number().int().nullable(),
    quoteCurrency: z.string().nullable(),
    outcomeNote: z.string().nullable(),
    exception: z.boolean(),
    createdAt: Iso,
  })
  .openapi('OperatorSupportCall');

/** Plain text, 1 to 5,000 characters after trimming. Never HTML: every surface renders it as text. */
export const SupportBodySchema = z.string().trim().min(1).max(SUPPORT_BODY_MAX).openapi({ description: 'Plain text; rendered as text everywhere, never as HTML.' });

const ContextInput = z
  .record(z.string(), z.unknown())
  .nullable()
  .optional()
  .openapi({
    description:
      'The context pack (allow-list): platform (web|ios|android), appVersion, route, screen, lastErrorId, lastRequestIds (max 5), errorCode (an upper-case code such as ALLOCATION_HELD; MUT-1952), requestId (the refused request id), guideId, feature. Unknown keys are dropped and strings cut to 200 characters; plan and locale are set by the server. null = the person removed the line.',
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
  call: PersonSupportCallSchema.optional().openapi({ description: 'MUT-1245: the call this staff reply offers; the body already says it in words. Additive since 1.366.0-mut1245.' }),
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

export const PersonSupportThreadSchema = z
  .object({ ...PersonThreadSummary, messages: z.array(PersonMessage), calls: z.array(PersonSupportCallSchema).openapi({ description: 'MUT-1245: the calls offered on the thread, oldest first. Additive since 1.366.0-mut1245.' }) })
  .openapi('PersonSupportThread');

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
      z.object({
        id: z.string().uuid(),
        authorKind: z.enum(['person', 'staff', 'system']),
        authorName: z.string().nullable(),
        kind: z.enum(['message', 'reply', 'note']),
        body: z.string(),
        draftUsed: z.boolean(),
        createdAt: Iso,
        call: OperatorSupportCallSchema.optional().openapi({ description: 'MUT-1245: the call this message offers (a reply; an on-site quote: a note).' }),
      }),
    ),
    calls: z.array(OperatorSupportCallSchema).openapi({ description: 'MUT-1245: the calls offered on the thread, oldest first. Additive since 1.366.0-mut1245.' }),
    callAllowance: z
      .object({ plan: z.string(), allowance: z.number().int().nullable(), used: z.number().int() })
      .openapi({ description: 'MUT-1245: the requester’s calls this calendar quarter (Asia/Jerusalem) against their plan’s (support settings); `allowance` null = by exception only.' }),
    callSlotSuggestions: z.array(Iso).openapi({ description: 'MUT-1245: the next Tuesday and Thursday times inside the desk’s hours, for a callback offer.' }),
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
const CallsAQuarter = z.number().int().min(0).max(100).nullable();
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
    callAllowance: z
      .object({ starter: CallsAQuarter, solo: CallsAQuarter, business: CallsAQuarter, firm: CallsAQuarter })
      .openapi({ description: 'MUT-1245 (ADR-500): calls (online, callback) a calendar quarter per plan; null = by exception only. Defaults starter 0, solo null, business 1, firm 4. Never a plan limit. Additive since 1.366.0-mut1245.' }),
    updatedAt: Iso.nullable(),
  })
  .openapi('SupportSettings');

export const SupportSettingsRequestSchema = SupportSettingsSchema.omit({ updatedAt: true })
  .extend({ callAllowance: SupportSettingsSchema.shape.callAllowance.optional().openapi({ description: 'MUT-1245: absent = unchanged.' }) })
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

/** MUT-1245 (ADR-500): staff offer a call. */
export const OperatorSupportCallOfferRequestSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('callback'),
      slots: z.array(Iso).min(1).max(CALL_SLOTS_MAX).openapi({ description: `1 to ${CALL_SLOTS_MAX} distinct future times (in the next 60 days).` }),
      exception: z.boolean().optional().openapi({ description: 'Offer past the plan’s calls a quarter (audited support.call.exception); never counted.' }),
    }),
    z.object({
      kind: z.literal('online'),
      link: z.string().trim().min(1).max(CALL_LINK_MAX).openapi({ description: 'https://calendar.app.google/…, https://calendar.google.com/… or https://meet.google.com/… only (422 otherwise).' }),
      exception: z.boolean().optional(),
    }),
    z.object({
      kind: z.literal('onsite'),
      quoteMinor: z.number().int().min(0).max(100_000_000).openapi({ description: 'The quote in minor units (agorot, cents).' }),
      quoteCurrency: z.enum(SUPPORTED_CURRENCIES),
      note: z.string().trim().max(CALL_NOTE_MAX).nullable().optional(),
    }),
  ])
  .openapi('OperatorSupportCallOfferRequest');

export const SupportCallIdParamSchema = z.object({ callId: z.string().uuid().openapi({ param: { name: 'callId', in: 'path' } }) });
export const PersonSupportCallParamSchema = z.object({
  id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }),
  callId: z.string().uuid().openapi({ param: { name: 'callId', in: 'path' } }),
});
export const OperatorSupportCallBookedRequestSchema = z.object({ slotAt: Iso }).openapi('OperatorSupportCallBookedRequest');
export const OperatorSupportCallOutcomeRequestSchema = z
  .object({ outcome: z.enum(SUPPORT_CALL_OUTCOMES), note: z.string().trim().max(CALL_NOTE_MAX).nullable().optional() })
  .openapi('OperatorSupportCallOutcomeRequest');
export const PersonSupportCallPickRequestSchema = z
  .object({ slotAt: Iso, phone: z.string().trim().min(1).max(32).openapi({ description: 'With its country code (E.164 after spaces and dashes are dropped); 422 otherwise.' }) })
  .openapi('PersonSupportCallPickRequest');
