import { z } from '@hono/zod-openapi';
import { REVIEW_CONTENT_KINDS, REVIEW_ITEM_KINDS, REVIEW_OUTCOMES, REVIEW_STATUSES } from './records.js';

/** MUT-2258 (ADR-661): the review desk's API shapes. The reviewer's never carry the ticket key or who recorded what. */
export const ReviewTextSchema = z
  .object({ he: z.string().max(20_000).optional(), ar: z.string().max(20_000).optional(), en: z.string().max(20_000).optional() })
  .strict()
  .openapi('ReviewText', { description: 'Text in one or more of he, ar, en (at least one).' });

export const ReviewOptionSchema = z.object({ key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), label: ReviewTextSchema }).openapi('ReviewOption');

export const ReviewFileSchema = z
  .object({ name: z.string().min(1).max(200), mimeType: z.string(), sizeBytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
  .openapi('ReviewFile', { description: 'A file on a version: its facts. Its SHA-256 is part of the version hash.' });

export const ReviewStatusSchema = z.enum(REVIEW_STATUSES).openapi('ReviewStatus');
export const ReviewKindSchema = z.enum(REVIEW_ITEM_KINDS).openapi('ReviewKind');
export const ReviewContentKindSchema = z.enum(REVIEW_CONTENT_KINDS).openapi('ReviewContentKind');
export const ReviewOutcomeSchema = z.enum(REVIEW_OUTCOMES).openapi('ReviewOutcome');

export const ReviewVersionSchema = z
  .object({ id: z.string().uuid(), n: z.number().int(), body: ReviewTextSchema, whatChanged: ReviewTextSchema.nullable(), files: z.array(ReviewFileSchema), contentHash: z.string(), sentAt: z.string().datetime().nullable() })
  .openapi('ReviewVersion');

export const ReviewerPublicSchema = z.object({ names: ReviewTextSchema, titles: ReviewTextSchema }).openapi('ReviewerPublic', { description: 'The public name and professional title the reviewer had consented to show when he decided.' });

export const ReviewDecisionSchema = z
  .object({
    id: z.string().uuid(),
    versionId: z.string().uuid(),
    versionN: z.number().int(),
    outcome: ReviewOutcomeSchema,
    source: z.enum(['reviewer', 'meeting']),
    optionKey: z.string().nullable(),
    text: z.string().nullable(),
    saidOn: z.string().nullable().openapi({ description: 'Meeting answers: the day it was said (YYYY-MM-DD).' }),
    reviewer: ReviewerPublicSchema.nullable(),
    at: z.string().datetime(),
    withdrawn: z.boolean(),
  })
  .openapi('ReviewDecision');

export const ReviewNoteSchema = z
  .object({ id: z.string().uuid(), from: z.enum(['reviewer', 'operator']), authorName: z.string().nullable(), mine: z.boolean(), body: z.string(), at: z.string().datetime() })
  .openapi('ReviewNote');

export const ReviewSummarySchema = z
  .object({
    id: z.string().uuid(),
    kind: ReviewKindSchema,
    contentKind: ReviewContentKindSchema.nullable(),
    title: ReviewTextSchema,
    status: ReviewStatusSchema,
    versionN: z.number().int().nullable().openapi({ description: 'The latest sent version; null while only a draft exists.' }),
    waitingSince: z.string().datetime(),
  })
  .openapi('ReviewSummary');

export const ReviewDetailSchema = ReviewSummarySchema.extend({
  contextUrl: z.string().nullable(),
  options: z.array(ReviewOptionSchema),
  versions: z.array(ReviewVersionSchema),
  decisions: z.array(ReviewDecisionSchema),
  notes: z.array(ReviewNoteSchema),
}).openapi('ReviewDetail');

export const OperatorReviewSchema = ReviewDetailSchema.extend({
  ticketKey: z.string().nullable(),
  reviewerUserId: z.string().uuid().nullable(),
  createdVia: z.enum(['operator', 'agent']),
  closedAt: z.string().datetime().nullable(),
}).openapi('OperatorReview');

export const ReviewListSchema = z.object({ items: z.array(ReviewSummarySchema), nextCursor: z.string().nullable() }).openapi('ReviewList');
export const OperatorReviewListSchema = z
  .object({
    items: z.array(ReviewSummarySchema.extend({ ticketKey: z.string().nullable(), reviewerUserId: z.string().uuid().nullable() })),
    nextCursor: z.string().nullable(),
    /** Operator console only: until when the passkey step-up lets its writes through (null: the next write asks). */
    stepUpUntil: z.string().datetime().nullable().optional(),
  })
  .openapi('OperatorReviewList');

export const NewReviewSchema = z
  .object({
    kind: ReviewKindSchema,
    contentKind: ReviewContentKindSchema.nullable().optional(),
    title: ReviewTextSchema,
    body: ReviewTextSchema,
    options: z.array(ReviewOptionSchema).max(6).optional(),
    contextUrl: z.string().max(300).nullable().optional(),
    ticketKey: z.string().max(20).nullable().optional(),
    files: z.array(ReviewFileSchema).max(10).optional(),
    reviewerUserId: z.string().uuid().optional().openapi({ description: 'Absent: the only reviewer on the roster (409 REVIEWER_REQUIRED when there are none or several).' }),
    send: z.boolean().optional().openapi({ description: 'False keeps version 1 as a draft. Default true.' }),
  })
  .openapi('NewReview');

export const NewReviewVersionSchema = z
  .object({ body: ReviewTextSchema, whatChanged: ReviewTextSchema, files: z.array(ReviewFileSchema).max(10).optional(), send: z.boolean().optional() })
  .openapi('NewReviewVersion');

export const ReviewDecisionRequestSchema = z
  .object({ versionId: z.string().uuid(), outcome: ReviewOutcomeSchema, optionKey: z.string().max(40).nullable().optional(), text: z.string().max(20_000).nullable().optional() })
  .openapi('ReviewDecisionRequest');

export const MeetingAnswerSchema = z
  .object({ versionId: z.string().uuid(), optionKey: z.string().max(40).nullable().optional(), text: z.string().max(20_000).nullable().optional(), saidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .openapi('ReviewMeetingAnswer');

export const ReviewNoteRequestSchema = z.object({ body: z.string().min(1).max(4_000) }).openapi('ReviewNoteRequest');

export const ReviewerProfileSchema = z
  .object({ names: ReviewTextSchema, titles: ReviewTextSchema, consentedAt: z.string().datetime().nullable() })
  .openapi('ReviewerProfile', { description: 'The reviewer’s name and professional title on reviewed pages. Saving it is the consent to show it.' });
export const ReviewerProfileRequestSchema = z.object({ names: ReviewTextSchema, titles: ReviewTextSchema.nullable().optional() }).openapi('ReviewerProfileRequest');

export const ReviewerRosterSchema = z
  .object({
    reviewers: z.array(z.object({ userId: z.string().uuid(), name: z.string().nullable(), email: z.string().nullable(), reviewerAt: z.string().datetime(), profile: ReviewerProfileSchema.nullable(), open: z.number().int() })),
    /** Until when the passkey step-up lets a grant or removal through (null: the next one asks). */
    stepUpUntil: z.string().datetime().nullable(),
  })
  .openapi('ReviewerRoster');

export const ApprovedReviewSchema = z
  .object({
    itemId: z.string().uuid(),
    kind: ReviewKindSchema,
    contentKind: ReviewContentKindSchema.nullable(),
    title: ReviewTextSchema,
    contextUrl: z.string().nullable(),
    ticketKey: z.string().nullable(),
    versionN: z.number().int(),
    versionHash: z.string(),
    decisionId: z.string().uuid(),
    approvedAt: z.string().datetime(),
    reviewer: ReviewerPublicSchema.nullable().openapi({ description: 'Only a name the reviewer consented to show; null otherwise.' }),
  })
  .openapi('ApprovedReview');
export const ApprovedReviewListSchema = z.object({ items: z.array(ApprovedReviewSchema) }).openapi('ApprovedReviewList');
