import { z } from 'zod';

/**
 * MUT-2398 (epic MUT-1840): the part of Makhzan's API MTB3A uses, by hand from its `server/openapi.yaml` (0.11.0; saved
 * types are MAKH-55's). Answers are read leniently: a field we don't know is ignored, one we need that is missing or of
 * another shape makes the answer unusable (`MakhzanUnavailable`).
 */
export const UPLOAD_DOCUMENT_TYPES = ['id_card', 'company_registration', 'bank_confirmation'] as const;
export type UploadDocumentType = (typeof UPLOAD_DOCUMENT_TYPES)[number];
export const REQUEST_LANGUAGES = ['ar', 'he', 'en'] as const;
export type RequestLanguage = (typeof REQUEST_LANGUAGES)[number];

export interface MakhzanActor {
  id: string;
  name: string;
}

export type NewRequestItem =
  | { kind: 'UPLOAD'; documentType: UploadDocumentType }
  /** A saved type of the same office. */
  | { kind: 'UPLOAD'; documentType: 'custom'; typeId: string }
  /** Asked for by name only; nothing is saved. */
  | { kind: 'UPLOAD'; documentType: 'custom'; name: string }
  | { kind: 'SIGN'; documentType: 'quote' | 'custom'; name: string; document: { pdf: string; sha256: string }; place: { page: number; x: number; y: number; width: number; height: number } };

export interface NewRequest {
  ref: { entityType: string; entityId: string };
  sentBy: MakhzanActor;
  business: { name: string; line?: string; colour?: string };
  language: RequestLanguage;
  recipient: { name: string; email?: string };
  dueOn?: string;
  items: NewRequestItem[];
}

/** MUT-2688: why Makhzan can't take a document to sign. Any other word it answers is not passed on. */
export const DOCUMENT_REFUSALS = ['UNREADABLE', 'FORM', 'SIGNED_VISIBLY', 'LAYERS', 'ROTATED', 'PLACE'] as const;
export type DocumentRefusal = (typeof DOCUMENT_REFUSALS)[number];
/** `problem` of a document nobody signed in time: its PDF is deleted there 30 days after the link ended. */
export const DELETED_PROBLEM = 'DELETED';

const when = z.string().datetime({ offset: true }).nullish();
const ItemSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['UPLOAD', 'SIGN']),
  documentType: z.string().max(60),
  name: z.string().max(200).nullish(),
  typeId: z.string().uuid().nullish(),
  status: z.enum(['PENDING', 'SUBMITTED', 'REJECTED', 'SIGNED']),
  submission: z.number().int().min(0).nullish(),
  rejectReason: z.string().max(1000).nullish(),
  problem: z.string().max(40).nullish(),
  receivedAt: when,
  /** MAKH-87: sent, and being scanned: not the office's yet. An older Makhzan never says it. */
  checking: z.boolean().nullish(),
});
export const MakhzanRequestSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'CANCELLED']),
  ref: z.object({ entityType: z.string(), entityId: z.string() }).partial(),
  version: z.number().int().min(0).nullish(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  linkExpiresAt: when,
  sentAt: when,
  remindedAt: when,
  mailFailedAt: when,
  mailWaiting: z.boolean().nullish(),
  declineReason: z.string().max(40).nullish(),
  declineNote: z.string().max(4000).nullish(),
  /** MUT-2687: read for the signer only; an odd one never makes the request unreadable. The email is never kept (MUT-1851: records.ts `signerMark`). */
  recipient: z.object({ name: z.string().max(200), email: z.string().max(254).nullish().catch(null) }).nullish().catch(null),
  items: z.array(ItemSchema).max(50),
});
export type MakhzanRequest = z.infer<typeof MakhzanRequestSchema>;

/** MAKH-87: why a client won't send what was asked for. */
export const DECLINE_REASONS = ['NOT_AVAILABLE', 'NOT_FOR_ME', 'NOT_AGREED', 'OTHER'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
export const MAX_DECLINE_NOTE = 500;
/** What it takes for one document: PDF or JPEG, by content. */
export const MAX_DOCUMENT_FILES = 20;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/** MAKH-99: a code went out to the masked address, or none was needed. Anything unmasked is dropped. */
export const MASKED_EMAIL = /^[^@\s]{0,64}•[^@\s]{0,64}@[^@\s]{1,255}$/;
export const MakhzanCodeSentSchema = z.union([
  z.object({ confirmed: z.literal(true) }).transform(() => ({ confirmed: true as const, email: null, minutes: null })),
  z.object({ confirmed: z.literal(false), email: z.string().regex(MASKED_EMAIL).nullish().catch(null), minutes: z.number().int().positive().nullish().catch(null) }).transform((v) => ({ confirmed: false as const, email: v.email ?? null, minutes: v.minutes ?? null })),
]);
export type MakhzanCodeSent = z.infer<typeof MakhzanCodeSentSchema>;
export const MakhzanConfirmedSchema = z.object({ confirmed: z.literal(true) });

export const MakhzanLinkSchema = z.object({ url: z.string().url().max(2000), expiresAt: z.string().datetime({ offset: true }), code: z.string().regex(/^\d{6}$/).optional() });
export type MakhzanLink = z.infer<typeof MakhzanLinkSchema>;

export const MakhzanTypeSchema = z.object({ id: z.string().uuid(), name: z.string().min(1).max(200), removed: z.boolean() });
export const MakhzanTypesSchema = z.object({ types: z.array(MakhzanTypeSchema).max(500), manageUrl: z.string().url().max(2000).nullable() });

/** MUT-2591: the business's requests this month. `limit` null: Makhzan refuses nobody by number. */
export const MakhzanUsageSchema = z.object({
  used: z.number().int().min(0),
  limit: z.number().int().min(0).nullable(),
  nextMonthStartsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Its plan page for this business. An address we can't use never makes the number unusable. */
  planUrl: z.string().max(2000).nullish().catch(null),
});
export type MakhzanUsage = z.infer<typeof MakhzanUsageSchema>;

/** What a webhook says. Unknown types are let through, to be answered and forgotten. */
export const MakhzanEventSchema = z.object({
  id: z.string().uuid(),
  type: z.string().min(1).max(60),
  orgId: z.string().min(1).max(128),
  requestId: z.string().uuid().nullish(),
  version: z.number().int().min(0).nullish(),
});
export type MakhzanEvent = z.infer<typeof MakhzanEventSchema>;

export const TYPES_CHANGED_EVENT = 'document_types.changed';
/** Events about a request: read the request again. */
export const isRequestEvent = (type: string): boolean => /^(request|document)\.[a-z_]+$/.test(type);
