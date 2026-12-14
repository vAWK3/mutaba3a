import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/middleware.js';
import { requireScope, sessionAuth } from '../auth/middleware.js';
import { MAX_ATTACHMENT_BYTES } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { chequeFileType, readChequePhoto, wireOf } from '../cheques/read/reader.js';
import { ApiError } from '../errors.js';
import type { AiLimitEvents } from '../receipts/ai/limit-reached.js';
import type { ReceiptAiModel } from '../receipts/ai/model.js';
import type { OcrClient } from '../receipts/ocr-client.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ChequeReadResponseSchema, ErrorEnvelopeSchema } from '../schemas.js';
import { requestUsage } from '../usage/request.js';
import { PERSON } from './security.js';
import { errorResponses, validationResponse } from './shared.js';

/**
 * MUT-1478 (epic MUT-1401, cheques.md C6): `POST /v1/cheques/read`, the cheque photo's fields for the person to
 * confirm. Hosted only (signed-out local mode has no reader and answers 404: manual fields only), and 404 before
 * authentication while CHEQUES is off (the dark-launch table). A person's session only.
 */
export const CHEQUE_READ_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/cheques/read']);

export interface ChequeReadRouteDeps {
  store: LedgerStore;
  /** The unguarded store, for the photo's attachment row only (see ChequeReadDeps.attachments). */
  rawStore: LedgerStore;
  storage: AttachmentStorage | null;
  ocr: OcrClient;
  model: ReceiptAiModel | null;
  /** MUT-1647: where `ai_read_limit_reached` goes. */
  limitEvents?: AiLimitEvents;
}

const FILE_BODY = { required: true as const, content: { 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) }, 'image/png': { schema: z.string().openapi({ format: 'binary' }) } } };
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

export function chequeReadRoutes(deps: ChequeReadRouteDeps): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.use(
    '/v1/cheques/read',
    bodyLimit({
      maxSize: MAX_ATTACHMENT_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A cheque photo is at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheques/read',
      tags: ['Cheques'],
      summary: 'Read a cheque from a photo',
      description:
        'MUT-1478: the raw JPEG or PNG (at most 10 MB). Answers the fields it read, each with its confidence, the direction (RECEIVED, ISSUED or UNSORTED) and the customer and Owed to prefill; nothing is saved but the photo (`imageFileId`). The CMC-7 line is read first; when OCR misses a required field the AI reader fills it, only for a person who turned AI reading on (since 1.439.0-mut1647: the same consent as receipts) and while the payer has AI reads left this week and month (`aiSkipped: limit` when not; never an error). Metered as a scan of the payer’s month (409 PLAN_LIMIT at its cap). 422 CHEQUE_UNREADABLE (a photo nothing can be read from), 413, 504 CHEQUE_READ_UNAVAILABLE. Signed out: 404, the person types the fields. Since 1.399.0-mut1478; 404 while CHEQUES is off.',
      security: PERSON,
      middleware: [requireScope('payments:write')] as const,
      request: { body: FILE_BODY },
      responses: { 200: json('What the photo says', ChequeReadResponseSchema), 413: json('Over 10 MB', ErrorEnvelopeSchema), 504: json('The reader did not answer', ErrorEnvelopeSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      if (!c.get('cheques')) throw new ApiError('NOT_FOUND', 'Not found');
      if (!deps.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment');
      const { organization, user } = sessionAuth(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 'The photo is too large');
      const mimeType = chequeFileType(bytes);
      if (!mimeType) throw new ApiError('VALIDATION_FAILED', 'A cheque photo is a JPEG or a PNG', { field: 'body', reason: 'CHEQUE_FILE_TYPE' });
      const result = await readChequePhoto(
        { store: deps.store, attachments: deps.rawStore.attachments, storage: deps.storage, ocr: deps.ocr, model: deps.model, now: c.get('now'), ...(deps.limitEvents ? { limitEvents: deps.limitEvents } : {}) },
        { organization, userId: user.id, bytes, mimeType, requestId: c.get('requestId'), usage: requestUsage(deps.store, c, organization), canUpgrade: c.get('planCheckout') },
      );
      const { values, confidence } = wireOf(result.fields);
      return c.json(
        { readId: result.readId, imageFileId: result.imageFileId, fields: values, confidence, aiRead: result.aiRead, aiSkipped: result.aiSkipped, notCheque: result.notCheque, direction: result.direction, directionConfidence: result.directionConfidence, paymentAccountId: result.paymentAccountId, match: result.match },
        200,
      );
    },
  );
  return app;
}
