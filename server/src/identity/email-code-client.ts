/**
 * BAR-38 / BAR-45 (ADR-711 d11): MTB3A's client for the email-code service (`barmajiyat-platform/services/email-code`,
 * contract `openapi.yaml` 0.13.0, read by hand). A backend acts for a person: the key is the app's own service key, the
 * code is bound to the person's Identity uid. Used for the mailbox proof when linking (ADR-711 d5). Off when unset.
 */
export type CodeLocale = 'ar' | 'en' | 'he';

export type CodeVerdict =
  | { result: 'OK' }
  | { result: 'WRONG'; attemptsLeft: number }
  | { result: 'LOCKED' | 'EXPIRED' | 'NONE' }
  | { result: 'RATE_LIMITED'; retryAfterSeconds: number };

export type CodeSend = { sent: true; expiresAt: string; resendAfterSeconds: number } | { sent: false; reason: 'COOLDOWN' | 'RATE_LIMITED'; retryAfterSeconds: number }
  /** 0.4.0: the address is not (or no longer) the uid's verified one at Barmajiyat. 0.9.0: mail to it bounced before; no code gets there. */
  | { sent: false; reason: 'EMAIL_NOT_OWNED' | 'ADDRESS_UNREACHABLE' };

export interface EmailCodeClient {
  send(uid: string, email: string, locale: CodeLocale): Promise<CodeSend>;
  verify(uid: string, code: string): Promise<CodeVerdict>;
}

export class EmailCodeUnavailable extends Error {
  /** `status` 0: it did not answer at all. */
  constructor(readonly status: number) {
    super(`email-code service: ${status}`);
  }
}

interface Wire { expiresAt?: string; resendAfterSeconds?: number; error?: { code?: string; attemptsLeft?: number; retryAfterSeconds?: number } }

export interface EmailCodeClientConfig { baseUrl: string; app: string; secret: string; fetch?: typeof globalThis.fetch; timeoutMs?: number }

const TIMEOUT_MS = 10_000;

export function createEmailCodeClient(config: EmailCodeClientConfig): EmailCodeClient {
  const doFetch = config.fetch ?? globalThis.fetch;
  async function post(path: string, body: unknown): Promise<{ status: number; json: Wire }> {
    let res: Response;
    try {
      res = await doFetch(new URL(path, config.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-service-key': `${config.app}.${config.secret}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS),
      });
    } catch {
      throw new EmailCodeUnavailable(0);
    }
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Wire };
  }
  return {
    async send(uid, email, locale) {
      const { status, json } = await post('/v1/codes', { uid, email, locale });
      if (status === 201) return { sent: true, expiresAt: String(json.expiresAt), resendAfterSeconds: Number(json.resendAfterSeconds) };
      if (status === 429) return { sent: false, reason: json.error?.code === 'COOLDOWN' ? 'COOLDOWN' : 'RATE_LIMITED', retryAfterSeconds: Number(json.error?.retryAfterSeconds ?? 60) };
      if (status === 403 && json.error?.code === 'EMAIL_NOT_OWNED') return { sent: false, reason: 'EMAIL_NOT_OWNED' };
      if (status === 409 && json.error?.code === 'ADDRESS_UNREACHABLE') return { sent: false, reason: 'ADDRESS_UNREACHABLE' };
      throw new EmailCodeUnavailable(status);
    },
    async verify(uid, code) {
      const { status, json } = await post('/v1/codes/verify', { uid, code });
      if (status === 200) return { result: 'OK' };
      const c = json.error?.code;
      if (status === 400 && c === 'CODE_WRONG') return { result: 'WRONG', attemptsLeft: Number(json.error?.attemptsLeft ?? 0) };
      if (status === 400) return { result: 'NONE' };
      if (status === 410) return { result: 'EXPIRED' };
      if (status === 423) return { result: 'LOCKED' };
      if (status === 429) return { result: 'RATE_LIMITED', retryAfterSeconds: Number(json.error?.retryAfterSeconds ?? 60) };
      throw new EmailCodeUnavailable(status);
    },
  };
}
