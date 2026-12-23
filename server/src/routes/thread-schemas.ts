import { z } from '@hono/zod-openapi';
import { CONVERSATION_BODY_MAX } from '../support/threads.js';
import { INQUIRY_ANSWERS, INQUIRY_REASONS, INQUIRY_SUBJECT_TYPES } from '../support/records.js';
import { FILE_SOURCE_KINDS } from '../support/file-sources.js';
import { AttachmentDownloadSchema, AttachmentMimeTypeSchema, ReceiptDownloadQuerySchema, SignedUploadSchema } from '../schemas.js';

/** MUT-1711 (MUT-1427 S1, ADR-508): the request and response shapes of accountant-client conversations. Since 1.381.0-mut1711. */
const Iso = z.string().datetime();
const Uuid = z.string().uuid();

/** MUT-1563 (ADR-747): a question about one record. */
export const InquirySubjectTypeSchema = z.enum(INQUIRY_SUBJECT_TYPES).openapi('InquirySubjectType', { description: 'income_entry = a Received (its payment id); external_invoice = an invoice issued elsewhere.' });
export const InquiryReasonSchema = z.enum(INQUIRY_REASONS).openapi('InquiryReason', { description: 'wrong_category is an expense\'s only.' });
export const InquirySchema = z
  .object({
    state: z.enum(['open', 'answered', 'closed']).openapi({ description: 'answered: the client wrote last. closed: a write answers 409 INQUIRY_CLOSED.' }),
    reasons: z.array(InquiryReasonSchema),
    subject: z.object({
      type: InquirySubjectTypeSchema,
      id: Uuid,
      exists: z.boolean().openapi({ description: 'false once the record was deleted; the label below keeps what it was.' }),
      kind: z.string().openapi({ description: 'expense, income, or an issued document\'s type (TAX_INVOICE…), when asked.' }),
      date: z.string().openapi({ description: 'YYYY-MM-DD, when asked.' }),
      party: z.string().nullable().openapi({ description: 'The supplier or the customer, when asked.' }),
      number: z.string().nullable(),
    }),
    createdAt: Iso,
    closedAt: Iso.nullable(),
  })
  .openapi('Inquiry');

/** MUT-1714 (S4a, ADR-508 amendment): the file on a message. `checking` until the scan says clean; `blocked` when it did not. */
export const ThreadFileSchema = z
  .object({
    id: Uuid,
    filename: z.string(),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int(),
    state: z.enum(['checking', 'ready', 'blocked']).openapi({ description: 'ready: the other side can open it (GET …/files/{fileId}/download). checking: not scanned yet. blocked: the scan refused it; it is never served.' }),
  })
  .openapi('ThreadFile');

export const ThreadMessageSchema = z
  .object({
    id: Uuid,
    from: z.enum(['client', 'accountant']).openapi({ description: 'client = an owner of the profile; accountant = the accountant.' }),
    mine: z.boolean().openapi({ description: 'The caller wrote it.' }),
    authorName: z.string().nullable().openapi({ description: "The accountant's name when they wrote it; null for a client's message." }),
    body: z.string().openapi({ description: 'May be empty when the message carries a file.' }),
    createdAt: Iso,
    file: ThreadFileSchema.nullable().openapi({ description: 'MUT-1714: the one file on the message, or null. Since 1.436.0-mut1714.' }),
    reasons: z.array(InquiryReasonSchema).optional().openapi({ description: 'MUT-1563, in a question: the reasons this message asked with. Absent when none.' }),
    answerCode: z.enum(INQUIRY_ANSWERS).optional().openapi({ description: "MUT-1563: the client's one-tap answer; the apps word it." }),
    filedAsReceipt: z.boolean().optional().openapi({ description: "MUT-1563: true when the file was also added to the expense as a receipt." }),
    broadcast: z.boolean().optional().openapi({ description: "The accountant's own message came from a send to several client books. Only on the accountant's side; absent for a client." }),
  })
  .openapi('ThreadMessage');

export const ThreadSummarySchema = z
  .object({
    id: Uuid,
    kind: z.enum(['accountant', 'document_inquiry']).openapi({ description: 'document_inquiry (since 1.560.0-mut1563): a question about one record, listed only when asked for with `kinds`.' }),
    inquiry: InquirySchema.optional().openapi({ description: 'MUT-1563: present on a document_inquiry.' }),
    profileId: Uuid,
    accountantUserId: Uuid.nullable().openapi({ description: "Null once the accountant's account is gone." }),
    accountantName: z.string().nullable(),
    state: z.enum(['open', 'ended']).openapi({ description: "ended: the accountant's access ended; the client reads it, a write answers 409 THREAD_ENDED." }),
    lastMessageAt: Iso,
    unread: z.boolean().openapi({ description: "The other side wrote after the caller's last read." }),
    youBlocked: z.boolean().optional().openapi({ description: "The client's view only: the caller blocked this accountant." }),
    blocked: z.boolean().optional().openapi({ description: 'The accountant\'s view only: an owner of the profile blocked them, so a write answers 403 THREAD_BLOCKED.' }),
    muted: z.boolean().optional().openapi({ description: "The client's view only, on the one conversation: the caller muted this accountant (no push or email; the app keeps every message). Since 1.382.0-mut1732." }),
  })
  .openapi('ThreadSummary');

export const ThreadDetailSchema = ThreadSummarySchema.extend({ messages: z.array(ThreadMessageSchema) }).openapi('ThreadDetail');

export const StartableAccountantSchema = z
  .object({
    grantId: Uuid.openapi({ description: 'The ACTIVE grant to start the conversation on (POST /v1/threads).' }),
    accountantName: z.string().nullable(),
  })
  .openapi('StartableAccountant');

export const ThreadListSchema = z
  .object({
    threads: z.array(ThreadSummarySchema),
    nextCursor: z.string().nullable(),
    startable: z.array(StartableAccountantSchema).openapi({ description: "MUT-1732: the profile's accountants with an ACTIVE grant and no conversation yet; empty after the first page. Since 1.382.0-mut1732." }),
  })
  .openapi('ThreadList');

export const StartThreadRequestSchema = z
  .object({ profileId: Uuid, grantId: Uuid.openapi({ description: 'An ACTIVE accountant grant on the profile (`startable[].grantId`).' }) })
  .openapi('StartThreadRequest');

const THREAD_KINDS = ['accountant', 'document_inquiry'] as const;
/** MUT-1563: `kinds=accountant,document_inquiry`. Absent = conversations only, so an app from before it never lists a question as one. */
const kindsField = z
  .string()
  .optional()
  .transform((v) => (v === undefined ? undefined : v.split(',')))
  .pipe(z.array(z.enum(THREAD_KINDS)).min(1).optional())
  .openapi({ param: { name: 'kinds', in: 'query' }, type: 'string', description: 'Comma-separated: accountant, document_inquiry. Absent = accountant. Since 1.560.0-mut1563.' });

export const ThreadListQuerySchema = z.object({
  profileId: Uuid.openapi({ param: { name: 'profileId', in: 'query' } }),
  cursor: z.string().optional().openapi({ param: { name: 'cursor', in: 'query' } }),
  limit: z.coerce.number().int().min(1).max(100).optional().openapi({ param: { name: 'limit', in: 'query' } }),
  kinds: kindsField,
});

export const AccountantInboxItemSchema = z
  .object({ id: Uuid, kind: z.enum(['accountant', 'document_inquiry']).optional().openapi({ description: 'Since 1.560.0-mut1563.' }), inquiry: InquirySchema.optional(), profileId: Uuid, profileName: z.string(), lastMessageAt: Iso, unread: z.boolean(), lastFrom: z.enum(['client', 'accountant']).openapi({ description: 'Who wrote last; accountant means waiting on the client.' }) })
  .openapi('AccountantInboxItem');

export const AccountantInboxSchema = z.object({ threads: z.array(AccountantInboxItemSchema), nextCursor: z.string().nullable() }).openapi('AccountantInbox');

export const AccountantInboxQuerySchema = z.object({
  cursor: z.string().optional().openapi({ param: { name: 'cursor', in: 'query' } }),
  limit: z.coerce.number().int().min(1).max(100).optional().openapi({ param: { name: 'limit', in: 'query' } }),
  kinds: kindsField,
});

export const AskInquiryRequestSchema = z
  .object({ subjectType: InquirySubjectTypeSchema, subjectId: Uuid, reasons: z.array(InquiryReasonSchema).max(INQUIRY_REASONS.length).default([]), text: z.string().trim().max(CONVERSATION_BODY_MAX).default('') })
  .strict()
  .refine((q) => q.reasons.length > 0 || q.text.length > 0, { message: 'A question needs a reason or a line', path: ['reasons'] })
  .openapi('AskInquiryRequest');
export const InquirySubjectQuerySchema = z.object({ subjectType: InquirySubjectTypeSchema.openapi({ param: { name: 'subjectType', in: 'query' } }), subjectId: Uuid.openapi({ param: { name: 'subjectId', in: 'query' } }) });
export const ProfileInquiryQuerySchema = InquirySubjectQuerySchema.extend({ profileId: Uuid.openapi({ param: { name: 'profileId', in: 'query' } }) });
export const InquiryListSchema = z.object({ inquiries: z.array(ThreadDetailSchema) }).openapi('InquiryList');

export const ThreadIdParamSchema = z.object({ id: Uuid.openapi({ param: { name: 'id', in: 'path' } }) });
export const ClientThreadParamSchema = z.object({ profileId: Uuid.openapi({ param: { name: 'profileId', in: 'path' } }) });
export const ClientThreadMessageParamSchema = z.object({
  profileId: Uuid.openapi({ param: { name: 'profileId', in: 'path' } }),
  id: Uuid.openapi({ param: { name: 'id', in: 'path' } }),
});
export const AccountantBlockParamSchema = z.object({ accountantUserId: Uuid.openapi({ param: { name: 'accountantUserId', in: 'path' } }) });

const MESSAGE_FIELDS = {
  body: z.string().trim().max(CONVERSATION_BODY_MAX).default('').openapi({ description: 'Required unless `fileId` is given.' }),
  fileId: Uuid.optional().openapi({ description: 'MUT-1714: a READY file you uploaded to this conversation (POST …/files, then …/complete) and have not sent. One file per message. Since 1.436.0-mut1714.' }),
};
const NEEDS_TEXT_OR_FILE = (m: { body: string; fileId?: string | undefined }) => m.body.length > 0 || m.fileId !== undefined;
const NEEDS_TEXT_OR_FILE_MESSAGE = { message: 'A message needs text or a file', path: ['body'] };

export const ThreadMessageRequestSchema = z.object(MESSAGE_FIELDS).refine(NEEDS_TEXT_OR_FILE, NEEDS_TEXT_OR_FILE_MESSAGE).openapi('ThreadMessageRequest');

/** MUT-1952 / MUT-1984 (ADR-559): a client's message that asks the accountant for help with a refused issue. */
export const AskForHelpSchema = z
  .object({
    code: z.string().regex(/^[A-Z0-9_]{1,64}$/).openapi({ description: 'The refusal\'s error code (details.reason, else code), e.g. ALLOCATION_HELD.' }),
    requestId: z.string().trim().min(1).max(64).optional().openapi({ description: 'The refused request\'s id (the X-Request-Id of the answer).' }),
  })
  .openapi('AskForHelp');

export const ClientThreadMessageRequestSchema = z
  .object({
    ...MESSAGE_FIELDS,
    help: AskForHelpSchema.optional().openapi({ description: 'Marks the message as an Ask for help on a refused or held issue: the accountant\'s push goes at once, even in quiet hours. Their mail still follows quiet hours.' }),
    answerCode: z.enum(INQUIRY_ANSWERS).optional().openapi({ description: 'MUT-1563: the one-tap answer to a missing_receipt question; `body` may then be empty. 422 anywhere else.' }),
    fileAsReceipt: z.boolean().optional().openapi({ description: 'MUT-1563: also add the file to the expense as a receipt. Only on a missing_receipt question about an expense that is still there; ignored otherwise (the file stays in the thread).' }),
  })
  .refine((m) => NEEDS_TEXT_OR_FILE(m) || m.answerCode !== undefined, NEEDS_TEXT_OR_FILE_MESSAGE)
  .openapi('ClientThreadMessageRequest');

export const ThreadWriteResponseSchema = z
  .object({
    message: ThreadMessageSchema,
    thread: ThreadDetailSchema.optional().openapi({ description: 'MUT-1563: the question with its messages; only when asking.' }),
    deferredUntil: Iso.nullable().openapi({ description: "When the other side's push and email go (quiet hours, 21:00-08:30 Asia/Jerusalem); null when now. The app shows the message at once either way." }),
  })
  .openapi('ThreadWriteResponse');

export const AccountantBlockSchema = z.object({ accountantUserId: Uuid, blocked: z.boolean() }).openapi('AccountantBlock');

/** MUT-1714: start a file upload; the same rules as a receipt (pdf, jpeg, png, 10 MB, a safe name). */
export const ThreadFileUploadRequestSchema = z
  .object({ filename: z.string().min(1).max(200), mimeType: AttachmentMimeTypeSchema, sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024) })
  .strict()
  .openapi('ThreadFileUploadRequest');

export const ThreadFileUploadResponseSchema = z.object({ file: ThreadFileSchema, upload: SignedUploadSchema }).openapi('ThreadFileUploadResponse');

export const ThreadFileParamSchema = z.object({ id: Uuid.openapi({ param: { name: 'id', in: 'path' } }), fileId: Uuid.openapi({ param: { name: 'fileId', in: 'path' } }) });
export const ClientThreadFileParamSchema = z.object({
  profileId: Uuid.openapi({ param: { name: 'profileId', in: 'path' } }),
  id: Uuid.openapi({ param: { name: 'id', in: 'path' } }),
  fileId: Uuid.openapi({ param: { name: 'fileId', in: 'path' } }),
});
export const ThreadFileDownloadQuerySchema = ReceiptDownloadQuerySchema.pick({ disposition: true });
export const ThreadFileDownloadSchema = AttachmentDownloadSchema;

/** MUT-1999 (S4b): a document already in MTB3A that can be sent in a conversation instead of an upload. */
export const FileSourceKindSchema = z.enum(FILE_SOURCE_KINDS).openapi('FileSourceKind');

export const FileSourceItemSchema = z
  .object({
    sourceId: z.string().openapi({ description: 'Opaque; send it to POST …/files/from-source.' }),
    kind: FileSourceKindSchema,
    title: z.string().openapi({ description: "The vendor or the document's title; the file name when it has neither." }),
    date: z.string().openapi({ description: "The document's own day (YYYY-MM-DD)." }),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int(),
  })
  .openapi('FileSourceItem');

export const FileSourcePageSchema = z.object({ items: z.array(FileSourceItemSchema), nextCursor: z.string().nullable() }).openapi('FileSourcePage');

export const FileSourceQuerySchema = z.object({
  kind: FileSourceKindSchema.optional().openapi({ param: { name: 'kind', in: 'query' } }),
  cursor: z.string().optional().openapi({ param: { name: 'cursor', in: 'query' } }),
  limit: z.coerce.number().int().min(1).max(50).optional().openapi({ param: { name: 'limit', in: 'query' } }),
});

export const ThreadFileFromSourceRequestSchema = z.object({ sourceId: z.string().min(1).max(100) }).strict().openapi('ThreadFileFromSourceRequest');
