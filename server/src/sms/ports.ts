/**
 * MUT-1436 (epic MUT-1400): the SMS port. One send, one provider message id back; a transport is one provider
 * (`http` in production, `log` in development, `memory` in tests and QA). A provider that is down throws SmsSendError
 * with `retryable` set for a 5xx or a network failure; the HTTP transport retries those itself, three attempts in all.
 */
export interface OutgoingSms {
  /** E.164. */
  to: string;
  text: string;
  /** The registered alphanumeric sender (MTB3A). */
  senderId: string;
}

export interface SmsTransport {
  readonly kind: 'http' | 'log' | 'memory';
  send(sms: OutgoingSms): Promise<{ providerId: string }>;
}

export class SmsSendError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'SmsSendError';
  }
}
