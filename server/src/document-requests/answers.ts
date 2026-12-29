import { validationError } from '../agreements/compose.js';
import { ApiError } from '../errors.js';
import { MakhzanRefused, MakhzanUnavailable } from '../makhzan/client.js';
import type { AttachmentRecord } from '../repositories/ports.js';
import { isHeld, type DocumentRequestRecord, type RequestFileRecord, type RequestItem } from './records.js';
import type { DocumentRequests } from './service.js';

/** What the office's routes and the client's (MUT-2687) answer alike. */

/** Makhzan's refusal or silence as this API's answer; never its own text. */
export async function makhzanAnswer<T>(requests: DocumentRequests, requestId: string | undefined, call: Promise<T>, row?: DocumentRequestRecord): Promise<T> {
  try {
    return await call;
  } catch (err) {
    const { logger } = requests.deps;
    if (err instanceof MakhzanUnavailable) {
      logger.warn({ event: 'makhzan_unavailable', reason: err.reason, requestId }, 'makhzan unavailable');
      throw new ApiError('SERVICE_UNAVAILABLE', 'Makhzan can’t be reached right now', { reason: 'MAKHZAN_UNAVAILABLE' });
    }
    if (!(err instanceof MakhzanRefused)) throw err;
    const conflict = (message: string) => new ApiError('CONFLICT', message, { reason: err.code, ...err.details });
    switch (err.code) {
      case 'NOT_FOUND':
        throw new ApiError('NOT_FOUND', 'Not found');
      case 'IDEMPOTENCY_CONFLICT':
        throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
      // 503, so that our own key is released and the same request can be sent again.
      case 'IDEMPOTENCY_IN_FLIGHT':
        throw new ApiError('SERVICE_UNAVAILABLE', 'The same request is still being worked on', { reason: 'MAKHZAN_BUSY' });
      case 'RATE_LIMITED':
        throw new ApiError('RATE_LIMITED', 'Too many requests; try again shortly', { retryAfterSeconds: err.details.retryAfterSeconds ?? 60 });
      case 'NOT_ENTITLED':
        throw new ApiError('CONFLICT', 'Makhzan is not on for your office', { reason: 'REQUESTS_OFF' });
      case 'MONTHLY_LIMIT':
        throw conflict('This month’s Makhzan requests are used up');
      case 'DOCUMENT_REFUSED':
        throw validationError('DOCUMENT_REFUSED', 'This file can’t be signed', { document: err.details.document ?? null });
      case 'PAYLOAD_TOO_LARGE':
        throw new ApiError('PAYLOAD_TOO_LARGE', 'A PDF is at most 10 MB');
      case 'TYPE_NOT_OFFERED':
      case 'NO_EMAIL':
      case 'NOT_SENT':
      case 'REMINDED':
        throw conflict('Makhzan did not take this');
      // MUT-1851: what a client sends in.
      case 'WRONG_KIND':
        throw validationError('WRONG_KIND', 'Send a PDF or a JPEG');
      case 'UNREADABLE':
        throw validationError('UNREADABLE', 'This file can’t be opened');
      case 'TOO_MANY_FILES':
        throw validationError('TOO_MANY_FILES', 'A document is at most 20 files');
      case 'NOT_AN_UPLOAD':
        throw conflict('This is a document to sign');
      case 'ALREADY_SENT':
      case 'REQUEST_CLOSED':
      case 'SIGNED':
      case 'DOCUMENT_CHANGED':
        // What the person saw is old: read it again, so the next look is right.
        if (row) await requests.reread(row).catch(() => {});
        throw conflict('The request changed since you read it');
      default:
        logger.warn({ event: 'makhzan_refused', code: err.code, status: err.status, requestId }, 'makhzan refused a request');
        throw validationError('REQUEST_REFUSED', 'Makhzan did not take this request');
    }
  }
}

export interface Held {
  file: RequestFileRecord;
  attachment: AttachmentRecord | null;
}
/** Our copy of what was sent last; null before. */
export const heldOf = (files: readonly Held[], item: RequestItem): Held | null => (isHeld(item) ? (files.find((f) => f.file.itemId === item.id && f.file.submission === item.submission) ?? null) : null);
export function fileView(held: Held | null) {
  if (!held) return null;
  const { file, attachment } = held;
  const scan = attachment?.scanStatus ?? 'PENDING';
  const state = file.state === 'WANTED' ? 'WAITING' : file.state !== 'STORED' || !attachment || scan === 'INFECTED' || scan === 'FAILED' ? 'REFUSED' : scan === 'CLEAN' ? 'READY' : 'CHECKING';
  return { state: state as 'WAITING' | 'CHECKING' | 'READY' | 'REFUSED', mimeType: attachment?.mimeType ?? null, sizeBytes: attachment?.sizeBytes ?? null };
}
