import { describe, expect, it } from 'vitest';
import { hashReplyToken, newReplyToken, replyAddressOf, supportRecipientOf } from '../inbound-address.js';

describe('the desk\'s inbound addresses (MUT-1242)', () => {
  it('support@ opens, reply+<token>@ answers, anything else is not the desk', () => {
    const token = newReplyToken();
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(newReplyToken()).not.toBe(token);
    expect(supportRecipientOf('Support@mtb3a.cloud')).toEqual({ kind: 'open' });
    expect(supportRecipientOf(replyAddressOf(token))).toEqual({ kind: 'reply', token });
    expect(supportRecipientOf('receipts@mtb3a.cloud')).toBeNull();
    expect(supportRecipientOf('support@mtb3a.com')).toBeNull();
    expect(supportRecipientOf('reply+short@mtb3a.cloud')).toBeNull();
  });

  it('stores only a SHA-256 of the token', () => {
    expect(hashReplyToken('a'.repeat(32))).toMatch(/^[0-9a-f]{64}$/);
    expect(hashReplyToken('a'.repeat(32))).not.toContain('a'.repeat(32));
  });
});
