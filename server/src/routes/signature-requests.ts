import { createHash } from 'node:crypto';
import { createRoute, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { validationError } from '../agreements/compose.js';
import { matchesDeclaredType } from '../attachments/magic-bytes.js';
import { cleanTypeName } from '../business-papers/custom-types.js';
import { ApiError } from '../errors.js';
import { REQUEST_LANGUAGES } from '../makhzan/contract.js';
import { ErrorEnvelopeSchema, IsoDateSchema, ProfileIdParamSchema } from '../schemas.js';

/** MUT-2688 (ADR-803): what POST /v1/clients/{profileId}/signature-requests takes. The route is in document-requests.ts, with the rest of a request. */
export const SIGNATURE_REQUESTS = '/v1/clients/{profileId}/signature-requests';
export const SIGNATURE_OPERATION = 'signature_requests.create';
/** What Makhzan takes for a document to sign. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_DETAILS_CHARS = 10_000;
/** The parts' own headers, and the details. */
const MULTIPART_SLACK = 64 * 1024;
const MIN_WIDTH = 80;
const MIN_HEIGHT = 24;
/** No page is larger (PDF 1.7, 200 inches). */
const MAX_POINTS = 14_400;

const tooLarge = () => new ApiError('PAYLOAD_TOO_LARGE', 'A PDF is at most 10 MB');
export const signatureBodyLimit = () => bodyLimit({ maxSize: MAX_PDF_BYTES + MULTIPART_SLACK, onError: (c) => c.json(tooLarge().toEnvelope(c.get('requestId')), 413) });

const PlaceSchema = z
  .object({
    page: z.number().int().min(1).max(10_000).openapi({ description: 'From 1.' }),
    x: z.number().min(0).max(MAX_POINTS),
    y: z.number().min(0).max(MAX_POINTS),
    width: z.number().min(MIN_WIDTH).max(MAX_POINTS),
    height: z.number().min(MIN_HEIGHT).max(MAX_POINTS),
  })
  .strict()
  .openapi('SignaturePlace', { description: 'Points (1/72 inch) from the lower left corner of the page’s visible area; at least 80 × 24. Makhzan checks that it fits the page.' });
export const SignatureDetailsSchema = z
  .object({
    name: z.string().max(200).openapi({ description: 'What the document is called, 1 to 60 characters; the client reads it after the code.' }),
    place: PlaceSchema,
    recipient: z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254) }).strict(),
    language: z.enum(REQUEST_LANGUAGES),
    dueOn: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .openapi('NewSignatureRequest');
export type SignatureDetails = z.infer<typeof SignatureDetailsSchema>;

/** Optional to the parser, so that a missing part gets its own reason from `readSignatureUpload`. */
const UploadSchema = z
  .object({
    file: z.any().optional().openapi({ type: 'string', format: 'binary', description: 'The PDF, at most 10 MB. MTB3A keeps no copy.' }),
    details: z.any().optional().openapi({ type: 'string', description: 'JSON: `NewSignatureRequest`.' }),
  })
  .openapi('SignatureRequestUpload', { required: ['file', 'details'] });

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
export const signatureRoute = <T extends z.ZodType>(requestSchema: T, tags: string[], security: Array<Record<string, string[]>>) =>
  createRoute({
    method: 'post',
    path: SIGNATURE_REQUESTS,
    tags,
    summary: 'Ask a client to sign a PDF',
    description:
      'One PDF, one signature. Makhzan emails the client, who reads and signs on its page; the sealed copy comes back on the request and opens through `…/document-requests/{requestId}/documents/{documentId}/file`. Follow, remind and cancel it as any document request. `details` is a JSON part, `NewSignatureRequest`. Needs a grant that writes and `docs.signatures` on for the office (409 CONFLICT reason SIGNATURES_OFF; `options.canAskSignature` says it before). 409 reason MONTHLY_LIMIT as for documents. 422 reason DOCUMENT_REFUSED with `document`: UNREADABLE, FORM, SIGNED_VISIBLY, LAYERS, ROTATED or PLACE; null when Makhzan gave another reason. Send an `Idempotency-Key`: the same key with the same PDF and details never asks twice. MUT-2688 (ADR-803). Since 1.643.0-mut2688.',
    security,
    request: { params: ProfileIdParamSchema, body: { required: true as const, content: { 'multipart/form-data': { schema: UploadSchema } } } },
    responses: {
      201: { description: 'Asked', content: { 'application/json': { schema: requestSchema } } },
      403: errorResponse('READ_ONLY_PROFILE, details.reason ACCOUNTANT_READ_ONLY: this grant only reads'),
      404: errorResponse('Not one of your office’s clients, or Makhzan is not connected on this server'),
      409: errorResponse('CONFLICT, details.reason SIGNATURES_OFF or MONTHLY_LIMIT'),
      413: errorResponse('PAYLOAD_TOO_LARGE: over 10 MB'),
      422: errorResponse('VALIDATION_FAILED, details.reason FILE_REQUIRED, DETAILS_INVALID, EMAIL_REQUIRED, NAME_INVALID, PLACE_INVALID, DUE_DATE_PAST, DOCUMENT_REFUSED or REQUEST_REFUSED; or IDEMPOTENCY_KEY_REUSED'),
      429: errorResponse('RATE_LIMITED'),
      503: errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE: Makhzan did not answer; try again with the same Idempotency-Key'),
    },
  });

/** The email first: it is the one thing a screen must ask for by itself. */
function refusedDetails(issues: ReadonlyArray<{ path: PropertyKey[] }>): ApiError {
  const fields = issues.map((i) => i.path.map(String).join('.'));
  if (fields.some((f) => f === 'recipient' || f === 'recipient.email')) return validationError('EMAIL_REQUIRED', 'A signature needs the client’s email', { field: 'recipient.email' });
  const place = fields.find((f) => f === 'place' || f.startsWith('place.'));
  if (place) return validationError('PLACE_INVALID', 'The place for the signature is not valid', { field: place });
  return validationError('DETAILS_INVALID', 'The details are not valid', { field: fields[0] || 'details' });
}

export interface SignatureUpload {
  details: SignatureDetails;
  pdf: Uint8Array;
  sha256: string;
}
/** The two parts, checked by content. Which page the place is on, and whether the PDF can be sealed, is Makhzan's to say. */
export async function readSignatureUpload(form: Record<string, unknown>): Promise<SignatureUpload> {
  const { file, details } = form;
  if (!(file instanceof File)) throw validationError('FILE_REQUIRED', 'Send the PDF as `file`', { field: 'file' });
  if (file.size > MAX_PDF_BYTES) throw tooLarge();
  // A part with its own content type arrives as a file.
  const text = typeof details === 'string' ? details : details instanceof File && details.size <= MAX_DETAILS_CHARS ? await details.text() : '';
  let raw: unknown = null;
  try {
    raw = text.length <= MAX_DETAILS_CHARS ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  if (typeof raw !== 'object' || raw === null) throw validationError('DETAILS_INVALID', 'Send the details as JSON in `details`', { field: 'details' });
  const parsed = SignatureDetailsSchema.safeParse(raw);
  if (!parsed.success) throw refusedDetails(parsed.error.issues);
  const name = cleanTypeName(parsed.data.name);
  if (!name) throw validationError('NAME_INVALID', 'A name is 1 to 60 characters', { field: 'name' });
  const pdf = new Uint8Array(await file.arrayBuffer());
  if (!matchesDeclaredType(pdf, 'application/pdf')) throw validationError('DOCUMENT_REFUSED', 'This file can’t be signed', { document: 'UNREADABLE' });
  return { details: { ...parsed.data, name }, pdf, sha256: createHash('sha256').update(pdf).digest('hex') };
}
