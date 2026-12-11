import { describe, expect, it } from 'vitest';
import { deliveryOf, sendCountOf, type DeliveryCopy } from '../delivery.js';

const at = (h: number) => new Date(Date.UTC(2026, 11, 9, h));
const copy = (channel: string, h: number, extra: Partial<DeliveryCopy> = {}): DeliveryCopy => ({ channel, producedAt: at(h), ...extra });

describe('deliveryOf (MUT-1605)', () => {
  it('no copies, download-only and print-only are NOT_SENT', () => {
    expect(deliveryOf([]).state).toBe('NOT_SENT');
    expect(deliveryOf([copy('DOWNLOAD', 1)]).state).toBe('NOT_SENT');
    expect(deliveryOf([copy('PRINT', 1), copy('DOWNLOAD', 2)])).toEqual({ state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null });
  });
  it('a share is SHARED and the latest wins', () => {
    expect(deliveryOf([copy('SHARE', 1), copy('SHARE', 3), copy('DOWNLOAD', 5)])).toEqual({ state: 'SHARED', at: at(3), channel: 'SHARE', to: null, emailState: null });
  });
  it('a delivered or pending send is SENT with its recipient', () => {
    expect(deliveryOf([copy('SEND', 2, { recipient: 'a@b.co', deliveryState: 'DELIVERED' })])).toEqual({ state: 'SENT', at: at(2), channel: 'EMAIL', to: 'a@b.co', emailState: 'DELIVERED' });
    expect(deliveryOf([copy('SEND', 2, { recipient: 'a@b.co', deliveryState: 'PENDING' })]).state).toBe('SENT');
  });
  it('a failed send falls back to a share, or to NOT_SENT', () => {
    const failed = copy('SEND', 4, { recipient: 'a@b.co', deliveryState: 'FAILED' });
    expect(deliveryOf([copy('SHARE', 1), failed]).state).toBe('SHARED');
    expect(deliveryOf([failed]).state).toBe('NOT_SENT');
  });
  it('a send after a share reads SENT; a share after a send still reads SENT', () => {
    expect(deliveryOf([copy('SHARE', 1), copy('SEND', 2, { recipient: 'x@y.co' })]).state).toBe('SENT');
    expect(deliveryOf([copy('SEND', 1, { recipient: 'x@y.co' }), copy('SHARE', 2)]).state).toBe('SENT');
  });
  it('MUT-1435: a bounced send is not counted as sent, and says Bounced', () => {
    const bounced = copy('SEND', 4, { recipient: 'a@b.co', deliveryState: 'BOUNCED' });
    expect(deliveryOf([bounced])).toMatchObject({ state: 'NOT_SENT', emailState: 'BOUNCED' });
    expect(deliveryOf([copy('SEND', 1, { recipient: 'a@b.co', deliveryState: 'DELIVERED' }), bounced])).toMatchObject({ state: 'SENT', to: 'a@b.co', emailState: 'BOUNCED' });
    expect(deliveryOf([copy('SEND', 2, { recipient: 'a@b.co', deliveryState: 'SENT' })]).emailState).toBe('SENT');
    expect(deliveryOf([copy('SEND', 2, { recipient: 'a@b.co', deliveryState: 'FAILED' })]).emailState).toBe('FAILED');
  });
});

describe('sendCountOf (MUT-1641)', () => {
  it('counts SEND copies that did not fail or bounce; shares and downloads never count', () => {
    expect(sendCountOf([])).toBe(0);
    expect(sendCountOf([copy('SEND', 1, { deliveryState: 'DELIVERED' }), copy('SEND', 2, { deliveryState: null }), copy('SEND', 3, { deliveryState: 'FAILED' }), copy('SEND', 4, { deliveryState: 'BOUNCED' }), copy('SHARE', 5), copy('DOWNLOAD', 6)])).toBe(2);
  });
});
