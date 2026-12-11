import type { OutgoingSms, SmsTransport } from '../ports.js';
import type { SmsSendError } from '../ports.js';

/** Tests and QA: keeps what was sent, and can be told to fail. */
export class MemorySmsTransport implements SmsTransport {
  readonly kind = 'memory' as const;
  readonly sent: Array<OutgoingSms & { providerId: string }> = [];
  failWith: SmsSendError | null = null;
  private next = 1;

  async send(sms: OutgoingSms): Promise<{ providerId: string }> {
    if (this.failWith) throw this.failWith;
    const providerId = `sms-${this.next++}`;
    this.sent.push({ ...sms, providerId });
    return { providerId };
  }
}
