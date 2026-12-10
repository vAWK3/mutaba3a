import { describe, expect, it } from 'vitest';
import { deliveryIntentFrom } from '../resend-webhook.js';

const FROM = 'MTB3A <no-reply@mail.example.test>';
const event = (type: string, data: Record<string, unknown> = {}) => ({ type, data: { from: FROM, email_id: 'msg-1', to: ['dana@example.com'], ...data } });

describe('deliveryIntentFrom (MUT-1435)', () => {
  it('maps delivered to DELIVERED and bounced or complained to BOUNCED', () => {
    expect(deliveryIntentFrom(event('email.delivered'), 'mail.example.test')).toEqual({ messageId: 'msg-1', state: 'DELIVERED' });
    expect(deliveryIntentFrom(event('email.bounced'), 'mail.example.test')).toEqual({ messageId: 'msg-1', state: 'BOUNCED' });
    expect(deliveryIntentFrom(event('email.complained'), 'mail.example.test')).toEqual({ messageId: 'msg-1', state: 'BOUNCED' });
  });
  it('ignores other events, other domains and a missing id', () => {
    expect(deliveryIntentFrom(event('email.opened'), 'mail.example.test')).toBeNull();
    expect(deliveryIntentFrom(event('email.delivered', { from: 'x@other.test' }), 'mail.example.test')).toBeNull();
    expect(deliveryIntentFrom(event('email.delivered', { email_id: undefined }), 'mail.example.test')).toBeNull();
    expect(deliveryIntentFrom(null, 'mail.example.test')).toBeNull();
  });
});
