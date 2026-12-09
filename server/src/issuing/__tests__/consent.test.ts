import { describe, expect, it } from 'vitest';
import { currentConsent, normalizeContact, type ConsentRow } from '../consent.js';

describe('normalizeContact (MUT-1184)', () => {
  it.each([
    ['0501234567', '+972501234567'],
    ['050-123 4567', '+972501234567'],
    ['+972 50-123-4567', '+972501234567'],
    ['972501234567', '+972501234567'],
    ['0521234567', '+972521234567'],
    ['03-1234567', '+97231234567'],
    ['+1 415 555 2671', '+14155552671'],
  ])('IL phone %s -> %s', (raw, expected) => {
    expect(normalizeContact({ phone: raw }, 'IL')).toEqual({ kind: 'PHONE', contact: expected });
  });

  it.each(['', 'abc', '123', '05012345678901'])('refuses the phone %j', (raw) => {
    expect(normalizeContact({ phone: raw }, 'IL')).toBeNull();
  });

  it('lowercases and trims an email', () => {
    expect(normalizeContact({ email: '  Dana@Example.COM ' }, 'IL')).toEqual({ kind: 'EMAIL', contact: 'dana@example.com' });
  });

  it.each(['', 'no-at', 'a@b', 'a b@c.com', '@c.com', 'a@@c.com'])('refuses the email %j', (raw) => {
    expect(normalizeContact({ email: raw }, 'IL')).toBeNull();
  });
});

describe('currentConsent', () => {
  const row = (id: string, state: 'GIVEN' | 'WITHDRAWN', at: string): ConsentRow => ({ id, state, recordedAt: new Date(at) });
  it('is the latest by recordedAt, then id', () => {
    expect(currentConsent([row('a', 'GIVEN', '2026-01-01T00:00:00Z'), row('b', 'WITHDRAWN', '2026-02-01T00:00:00Z')])?.id).toBe('b');
    expect(currentConsent([row('b', 'GIVEN', '2026-01-01T00:00:00Z'), row('c', 'WITHDRAWN', '2026-01-01T00:00:00Z')])?.id).toBe('c');
  });
  it('is null with no rows', () => expect(currentConsent([])).toBeNull());
});
