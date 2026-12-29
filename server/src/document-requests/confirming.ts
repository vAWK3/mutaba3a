import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { MakhzanRefused } from '../makhzan/client.js';
import { makhzanAnswer } from './answers.js';
import type { DocumentRequestRecord } from './records.js';
import type { DocumentRequests } from './service.js';

/**
 * MUT-1851 (ADR-801 d13, Makhzan's MAKH-99): the first answer to an office is confirmed with a code Makhzan emails to
 * the address that office gave. MTB3A only carries it: the code and the address are kept and logged nowhere.
 */

/** Two that wait for the person, and one still being worked on: nothing is settled, and the same key must go through afterwards. */
const WAITS_FOR_PERSON: ReadonlySet<string> = new Set(['CONFIRM_FIRST', 'CANNOT_CONFIRM']);
export const freesKey = (err: ApiError): boolean => err.code === 'OPERATION_IN_PROGRESS' || (err.code === 'CONFLICT' && WAITS_FOR_PERSON.has(String((err.details as { reason?: unknown } | undefined)?.reason)));

function clientRefusal({ code, details }: MakhzanRefused): ApiError | null {
  switch (code) {
    case 'CONFIRM_FIRST':
      return new ApiError('CONFLICT', 'Confirm with a code first', { reason: code, ways: details.ways ?? [], ...(details.email ? { email: details.email } : {}) });
    case 'CANNOT_CONFIRM':
    case 'WAY_NOT_OFFERED':
      return new ApiError('CONFLICT', 'This can’t be confirmed here that way', { reason: code, ways: details.ways ?? [] });
    case 'CODE_WRONG':
      return new ApiError('VALIDATION_FAILED', 'The code is wrong', { reason: code, triesLeft: details.triesLeft ?? 0 });
    case 'CODE_EXPIRED':
      return new ApiError('VALIDATION_FAILED', 'The code no longer works', { reason: code });
    // MTB3A's own words for it: the same request goes through once the first is done.
    case 'IDEMPOTENCY_IN_FLIGHT':
      return new ApiError('OPERATION_IN_PROGRESS', 'The same request is still being worked on');
    // 503: nothing about these pages is wrong, and the same request goes through once it is put right.
    case 'MAIL_FAILED':
    case 'FORBIDDEN':
    case 'BUSINESS_STOPPED':
      return new ApiError('SERVICE_UNAVAILABLE', 'Makhzan can’t take this right now', { reason: code });
    default:
      return null;
  }
}

/** `makhzanAnswer` for the client's own calls, which can be asked to confirm. The office's routes never are. */
export async function clientAnswer<T>(c: Context<AppEnv>, requests: DocumentRequests, row: DocumentRequestRecord, call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof MakhzanRefused) {
      if (err.code === 'RATE_LIMITED') c.header('Retry-After', String(err.details.retryAfterSeconds ?? 60));
      const refusal = clientRefusal(err);
      if (refusal) {
        // Makhzan's switch for our answers is off: ours is on too early (docs/operations/before-release.md).
        if (err.code === 'FORBIDDEN') requests.deps.logger.error({ event: 'makhzan_answers_forbidden', requestId: c.get('requestId') }, 'makhzan does not take answers from this app');
        throw refusal;
      }
    }
    return makhzanAnswer(requests, c.get('requestId'), Promise.reject(err), row);
  }
}
