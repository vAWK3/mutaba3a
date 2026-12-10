import type { OutgoingSms, SmsTransport } from '../ports.js';
import { SmsSendError } from '../ports.js';

export const SMS_HTTP_ATTEMPTS = 3;
const BACKOFF_MS = 300;

export interface HttpSmsOptions {
  url: string;
  apiKey: string;
  fetch?: typeof fetch;
  /** Injected so tests do not wait. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The Israeli provider's JSON API: POST {url} with a bearer key and `{ to, text, sender }`, answering `{ id }`. A 5xx or a
 * network failure is tried again (three attempts, backoff); a 4xx is final. The key never leaves this class.
 */
export class HttpSmsTransport implements SmsTransport {
  readonly kind = 'http' as const;
  private readonly doFetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: HttpSmsOptions) {
    this.doFetch = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async send(sms: OutgoingSms): Promise<{ providerId: string }> {
    let last: SmsSendError = new SmsSendError('sms provider unavailable', true);
    for (let attempt = 1; attempt <= SMS_HTTP_ATTEMPTS; attempt += 1) {
      try {
        return await this.once(sms);
      } catch (err) {
        if (!(err instanceof SmsSendError)) throw err;
        last = err;
        if (!err.retryable) throw err;
        if (attempt < SMS_HTTP_ATTEMPTS) await this.sleep(BACKOFF_MS * attempt);
      }
    }
    throw last;
  }

  private async once(sms: OutgoingSms): Promise<{ providerId: string }> {
    let res: Response;
    try {
      res = await this.doFetch(this.options.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey}` },
        body: JSON.stringify({ to: sms.to, text: sms.text, sender: sms.senderId }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new SmsSendError('sms provider unreachable', true);
    }
    if (res.status >= 500) throw new SmsSendError(`sms provider answered ${res.status}`, true);
    if (!res.ok) throw new SmsSendError(`sms provider refused (${res.status})`, false);
    const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
    if (!body || (typeof body.id !== 'string' && typeof body.id !== 'number') || String(body.id).length === 0) throw new SmsSendError('sms provider gave no message id', false);
    return { providerId: String(body.id).slice(0, 128) };
  }
}
