import { randomUUID } from 'node:crypto';
import type { Logger } from '../../logger.js';
import type { OutgoingSms, SmsTransport } from '../ports.js';

/** Development: writes the text to the log (never the whole number) and sends nothing. */
export class LogSmsTransport implements SmsTransport {
  readonly kind = 'log' as const;
  constructor(private readonly logger: Logger) {}

  async send(sms: OutgoingSms): Promise<{ providerId: string }> {
    const providerId = `log-${randomUUID()}`;
    this.logger.info({ providerId, toEnding: sms.to.slice(-3), senderId: sms.senderId, text: sms.text }, 'sms (log transport, not sent)');
    return { providerId };
  }
}
