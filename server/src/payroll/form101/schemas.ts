import { z } from '@hono/zod-openapi';
import { NewPasswordSchema } from '../../schemas.js';
import { PAYROLL_MAX_FILE_BYTES, PAYROLL_MIME_TYPES } from '../files.js';
import { EmployeeIdParamSchema } from '../schemas.js';
import { CARRY_OVER_PARTS, FORM_101_ATTACHMENT_KIND_LIST, FORM_101_STATUSES } from './types.js';

/**
 * MUT-1902 (story MUT-1887, ADR-546): the Form 101 contract. The employee's door (`/v1/form-101/*`, public: the token
 * in the body, then the signed session in `X-Form101-Session`) and the employer's invitation (payroll's two doors).
 * The form's own fields travel as one JSON object checked by the Appendix A table on the server (rules.ts); the
 * schema here does not repeat the table.
 */
const LOCALES = ['ar', 'he', 'en'] as const;
const token = z.string().min(20).max(100).openapi({ description: 'The invitation’s token, from the link’s fragment. Only ever in a request body.' });
const locale = z.enum(LOCALES);
const taxYear = z.number().int().min(2000).max(2100);

export const Form101ContactKindSchema = z.enum(['MOBILE', 'EMAIL']);

// ---- employer ------------------------------------------------------------------------------------------------------

export const CreateForm101InvitationRequestSchema = z
  .object({
    taxYear,
    /** One field: a mobile (05x… or E.164) or an e-mail, where the code goes. Stored sealed. */
    contact: z.string().trim().min(5).max(254),
    locale: locale.optional(),
  })
  .openapi('CreateForm101InvitationRequest');

export const Form101InvitationSchema = z
  .object({
    taxYear,
    contactKind: Form101ContactKindSchema,
    contactMasked: z.string().nullable(),
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime().openapi({ description: 'The first sign-in must happen before this; once the passcode is set it no longer limits the link.' }),
    passcodeSet: z.boolean(),
    lockedUntil: z.string().datetime().nullable(),
  })
  .openapi('Form101Invitation');

export const Form101InvitationCreatedSchema = Form101InvitationSchema.extend({ token: z.string().openapi({ description: 'Once, in this answer only: put it in the link’s fragment (`/101#<token>`).' }) }).openapi('Form101InvitationCreated');
export const Form101CurrentInvitationSchema = z.object({ invitation: Form101InvitationSchema.nullable() }).openapi('Form101CurrentInvitation');
export const Form101TaxYearQuerySchema = z.object({ taxYear: z.coerce.number().int().min(2000).max(2100) });
export { EmployeeIdParamSchema };

// ---- employee ------------------------------------------------------------------------------------------------------

export const Form101TokenRequestSchema = z.object({ token }).openapi('Form101TokenRequest');

export const Form101HelloSchema = z
  .object({
    employerName: z.string(),
    firstName: z.string(),
    taxYear,
    contactKind: Form101ContactKindSchema,
    contactMasked: z.string(),
    /** SEND_CODE: first visit (code, then a passcode). PASSWORD: a return visit (passcode, then code). */
    step: z.enum(['SEND_CODE', 'PASSWORD']),
    lockedUntil: z.string().datetime().nullable(),
  })
  .openapi('Form101Hello');

export const Form101SendCodeRequestSchema = z.object({ token, password: z.string().min(1).max(256).optional(), locale: locale.optional() }).openapi('Form101SendCodeRequest');
export const Form101CodeSentSchema = z.object({ sentTo: z.string(), resendAfterSeconds: z.number().int() }).openapi('Form101CodeSent');
export const Form101SignInRequestSchema = z.object({ token, code: z.string().regex(/^\d{6}$/) }).openapi('Form101SignInRequest');
export const Form101SessionSchema = z.object({ stage: z.enum(['SETUP', 'FULL']), session: z.string().openapi({ description: 'Send it as X-Form101-Session; kept in the page’s memory only.' }) }).openapi('Form101Session');
export const Form101PasscodeRequestSchema = z.object({ password: NewPasswordSchema }).openapi('Form101PasscodeRequest');

const ValidationSchema = z.object({ missing: z.array(z.string()), forbidden: z.array(z.string()), invalid: z.array(z.string()), attachmentsMissing: z.array(z.string()) }).openapi('Form101Validation');
const Part = z.enum(CARRY_OVER_PARTS);
const AttachmentKind = z.enum(FORM_101_ATTACHMENT_KIND_LIST as [string, ...string[]]);

export const Form101ViewSchema = z
  .object({
    version: z.object({
      id: z.string().uuid(),
      versionNo: z.number().int(),
      status: z.enum(FORM_101_STATUSES),
      taxYear,
      carriedParts: z.array(Part),
      confirmedParts: z.array(Part),
      lockedAt: z.string().datetime().nullable(),
      acceptedAt: z.string().datetime().nullable(),
      rejectedAt: z.string().datetime().nullable(),
      rejectedReason: z.string().nullable(),
      hasEmployeeCopy: z.boolean(),
    }),
    data: z.record(z.string(), z.unknown()).openapi({ description: 'The form (Appendix A parts as in server/src/payroll/form101/types.ts). Part A is the employer’s, filled from the profile.' }),
    applicableParts: z.array(Part),
    attachments: z.array(z.object({ kind: AttachmentKind, row: z.number().int().nullable() })),
    reusableKinds: z.array(AttachmentKind).openapi({ description: 'Documents on the last accepted form the employee may keep ("unchanged").' }),
    validation: ValidationSchema,
  })
  .openapi('Form101View');

export const Form101PartParamSchema = z.object({ part: z.enum(['B', 'C', 'D', 'E', 'F', 'H', 'I']).openapi({ param: { name: 'part', in: 'path' }, description: 'B ב, C ג, D ד, E ה, F ו, H ח, I ט' }) });
export const Form101ConfirmParamSchema = z.object({ part: Part.openapi({ param: { name: 'part', in: 'path' } }) });
export const Form101SavePartRequestSchema = z.object({ value: z.unknown().openapi({ description: 'The part’s answers: an object (an array of rows for C).' }) }).openapi('Form101SavePartRequest');

const row = z.number().int().min(0).max(20).nullable().optional();
export const Form101StartAttachmentRequestSchema = z
  .object({ kind: AttachmentKind, row, filename: z.string().min(1).max(200), mimeType: z.enum(PAYROLL_MIME_TYPES), sizeBytes: z.number().int().positive().max(PAYROLL_MAX_FILE_BYTES) })
  .openapi('Form101StartAttachmentRequest');
export const Form101CompleteAttachmentRequestSchema = z.object({ kind: AttachmentKind, row, fileId: z.string().uuid() }).openapi('Form101CompleteAttachmentRequest');
export const Form101ReuseAttachmentRequestSchema = z.object({ kind: AttachmentKind }).openapi('Form101ReuseAttachmentRequest');
export const Form101MissingSchema = z.object({ validation: ValidationSchema, unconfirmedParts: z.array(Part) }).openapi('Form101Missing');
export const Form101LockRequestSchema = z.object({ password: z.string().min(1).max(256), declarationAccepted: z.boolean(), locale }).openapi('Form101LockRequest');
export const Form101VersionListSchema = z
  .object({ versions: z.array(z.object({ id: z.string().uuid(), versionNo: z.number().int(), status: z.enum(FORM_101_STATUSES), lockedAt: z.string().datetime().nullable(), acceptedAt: z.string().datetime().nullable(), rejectedAt: z.string().datetime().nullable(), rejectedReason: z.string().nullable() })) })
  .openapi('Form101VersionList');
export const Form101DownloadRequestSchema = z.object({ versionId: z.string().uuid() }).openapi('Form101DownloadRequest');
export const Form101DownloadSchema = z.object({ url: z.string().url(), expiresAt: z.string().datetime(), filename: z.string() }).openapi('Form101Download');

// ---- MUT-1903: the employer's review -------------------------------------------------------------------------------

export const Form101VersionParamSchema = EmployeeIdParamSchema.extend({ versionId: z.string().uuid().openapi({ param: { name: 'versionId', in: 'path' } }) });
export const Form101AttachmentParamSchema = Form101VersionParamSchema.extend({ attachmentId: z.string().uuid().openapi({ param: { name: 'attachmentId', in: 'path' } }) });

const VersionSummary = z
  .object({
    id: z.string().uuid(),
    taxYear,
    versionNo: z.number().int(),
    status: z.enum(FORM_101_STATUSES),
    lockedAt: z.string().datetime().nullable(),
    acceptedAt: z.string().datetime().nullable(),
    rejectedAt: z.string().datetime().nullable(),
    rejectedReason: z.string().nullable(),
    signedAt: z.string().datetime().nullable().openapi({ description: 'U: the signature’s time-stamp (or the server’s verification when it has none); A: when MTB3A signed.' }),
    signatureMethod: z.enum(['UPLOAD', 'IN_APP']).nullable(),
  })
  .openapi('Form101VersionSummary');

export const Form101QueueQuerySchema = z.object({ cursor: z.string().max(200).optional() });
export const Form101QueueSchema = z
  .object({
    items: z.array(z.object({ versionId: z.string().uuid(), employeeId: z.string().uuid(), firstName: z.string().nullable(), lastName: z.string().nullable(), taxYear, versionNo: z.number().int(), lockedAt: z.string().datetime() })),
    next: z.string().nullable(),
  })
  .openapi('Form101Queue');

export const Form101ArchiveQuerySchema = z.object({ taxYear: z.coerce.number().int().min(2000).max(2100).optional() });
export const Form101ArchiveSchema = z.object({ versions: z.array(VersionSummary), missing: z.boolean().nullable().openapi({ description: 'With taxYear: true when that year has no accepted form (defective, rule ב.3.א).' }) }).openapi('Form101Archive');

export const Form101ReviewQuerySchema = z.object({ reveal: z.enum(['true', 'false']).optional() });
export const Form101ReviewSchema = z
  .object({
    version: VersionSummary,
    data: z.record(z.string(), z.unknown()).openapi({ description: 'The form; ID and passport numbers as their last 4 unless revealed.' }),
    attachments: z.array(z.object({ id: z.string().uuid(), kind: AttachmentKind, row: z.number().int().nullable() })),
    declaration: z.object({ text: z.string().nullable(), hash: z.string().nullable(), locale: z.string().nullable() }),
    signing: z.enum(['upload', 'inApp']).openapi({ description: 'Which adapter is live here: upload (sign with your own certificate) or inApp.' }),
  })
  .openapi('Form101Review');

export const Form101PdfQuerySchema = z.object({ file: z.enum(['to-sign', 'copy', 'signed']) });
export const Form101RejectRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).openapi('Form101RejectRequest');
export const Form101DecisionSchema = VersionSummary;
