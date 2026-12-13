import { ApiError, apiErrorReason, send, type Schemas } from '../../api/client';

/**
 * MUT-1904 (story MUT-1887): the employee's door to their Form 101, public (`/v1/form-101/*`). The invitation's token
 * only ever goes in a request body; after sign-in the signed session travels in `X-Form101-Session` and every answer
 * carries a renewed one, which `Answer.session` hands back. Nothing is kept in browser storage (ADR-396).
 */
export type Form101View = Schemas['Form101View'];
export type Form101Hello = Schemas['Form101Hello'];
export type Form101Part = 'B' | 'C' | 'D' | 'E' | 'F' | 'H' | 'I';
export type Form101Locale = 'ar' | 'he' | 'en';
export type Form101Validation = Form101View['validation'];

export interface Answer<T> {
  data: T;
  /** The renewed session; null when the answer carried none (the pre-session calls). */
  session: string | null;
}

async function call<T>(method: 'POST' | 'PUT', path: string, body?: unknown, session?: string): Promise<Answer<T>> {
  const response = await send(method, path, { body: body ?? {}, form101Session: session });
  return { data: (await response.json()) as T, session: response.headers.get('X-Form101-Session') };
}

export const form101Api = {
  hello: (token: string) => call<Form101Hello>('POST', '/v1/form-101/hello', { token }),
  sendCode: (body: { token: string; password?: string; locale?: Form101Locale }) => call<Schemas['Form101CodeSent']>('POST', '/v1/form-101/code', body),
  signIn: (body: { token: string; code: string }) => call<Schemas['Form101Session']>('POST', '/v1/form-101/sign-in', body),
  setPasscode: (session: string, password: string) => call<Schemas['Form101Session']>('POST', '/v1/form-101/passcode', { password }, session),
  draft: (session: string) => call<Form101View>('POST', '/v1/form-101/draft', undefined, session),
  newVersion: (session: string) => call<Form101View>('POST', '/v1/form-101/new-version', undefined, session),
  savePart: (session: string, part: Form101Part, value: unknown) => call<Form101View>('PUT', `/v1/form-101/parts/${part}`, { value }, session),
  confirmPart: (session: string, part: 'B' | 'C' | 'F') => call<Form101View>('POST', `/v1/form-101/parts/${part}/confirm`, undefined, session),
  startAttachment: (session: string, body: Schemas['Form101StartAttachmentRequest']) => call<Schemas['StartPayrollUploadResponse']>('POST', '/v1/form-101/attachments', body, session),
  completeAttachment: (session: string, body: Schemas['Form101CompleteAttachmentRequest']) => call<Form101View>('POST', '/v1/form-101/attachments/complete', body, session),
  reuseAttachment: (session: string, kind: Schemas['Form101ReuseAttachmentRequest']['kind']) => call<Form101View>('POST', '/v1/form-101/attachments/reuse', { kind }, session),
  missing: (session: string) => call<Schemas['Form101Missing']>('POST', '/v1/form-101/missing', undefined, session),
  lock: (session: string, body: { password: string; declarationAccepted: boolean; locale: Form101Locale }) => call<Form101View>('POST', '/v1/form-101/lock', body, session),
  versions: (session: string) => call<Schemas['Form101VersionList']>('POST', '/v1/form-101/versions', undefined, session),
  download: (session: string, versionId: string) => call<Schemas['Form101Download']>('POST', '/v1/form-101/download', { versionId }, session),
};

/** What went wrong, as the page tells it. One reader for every call so each screen maps the same reasons. */
export type Form101Problem = 'dead' | 'locked' | 'session' | 'offline' | 'wrongCode' | 'wrongPassword' | 'codeExpired' | 'resendWait' | 'waiting' | 'sent' | 'incomplete' | 'weakPassword' | 'failed';

export function problemOf(error: unknown): { problem: Form101Problem; lockedUntil: string | null } {
  if (!(error instanceof ApiError)) return { problem: 'failed', lockedUntil: null };
  const reason = apiErrorReason(error);
  const lockedUntil = (error.details as { lockedUntil?: unknown } | null)?.lockedUntil;
  const until = typeof lockedUntil === 'string' ? lockedUntil : null;
  if (error.code === 'NETWORK') return { problem: 'offline', lockedUntil: null };
  if (reason === 'F101_LOCKED') return { problem: 'locked', lockedUntil: until };
  if (error.status === 404) return { problem: 'dead', lockedUntil: null };
  if (reason === 'F101_SESSION' || (error.status === 401 && reason === undefined)) return { problem: 'session', lockedUntil: null };
  if (reason === 'F101_CODE_WRONG') return { problem: 'wrongCode', lockedUntil: null };
  if (reason === 'F101_PASSWORD_WRONG') return { problem: 'wrongPassword', lockedUntil: null };
  if (reason === 'F101_CODE_EXPIRED') return { problem: 'codeExpired', lockedUntil: null };
  if (reason === 'F101_CODE_RESEND') return { problem: 'resendWait', lockedUntil: null };
  if (reason === 'F101_WAITING_REVIEW') return { problem: 'waiting', lockedUntil: null };
  if (reason === 'F101_LOCKED_VERSION') return { problem: 'sent', lockedUntil: null };
  if (reason === 'F101_INCOMPLETE' || reason === 'F101_PART_NOT_CONFIRMED' || reason === 'F101_PART_INCOMPLETE') return { problem: 'incomplete', lockedUntil: null };
  if (error.status === 429) return { problem: 'locked', lockedUntil: until };
  return { problem: 'failed', lockedUntil: null };
}
