import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import { daysToAccept, inviteOutcome, landingPath, redeemFailure } from '../firmInviteState';

const api = (status: number, code: string, details: unknown = null) => new ApiError(status, code as never, code, details);
const gone = (state: unknown) => api(410, 'SETUP_LINK_UNUSABLE', { state });

describe('a link or an accept that is refused', () => {
  it.each(['expired', 'used', 'revoked', 'invalid'])('410 %s is the matching dead link', (state) => {
    expect(inviteOutcome(gone(state))).toEqual({ kind: 'gone', state });
  });
  it('an unknown state, a 404 and a 422 read as invalid', () => {
    expect(inviteOutcome(gone('weird'))).toEqual({ kind: 'gone', state: 'invalid' });
    expect(inviteOutcome(api(404, 'NOT_FOUND'))).toEqual({ kind: 'gone', state: 'invalid' });
    expect(inviteOutcome(api(422, 'VALIDATION_FAILED'))).toEqual({ kind: 'gone', state: 'invalid' });
  });
  it('another address is signed in; the firm filled up; an outage', () => {
    expect(inviteOutcome(api(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 'l•••@gmail.com' }))).toEqual({ kind: 'wrongEmail', maskedEmail: 'l•••@gmail.com' });
    expect(inviteOutcome(api(409, 'PLAN_LIMIT', { limit: 'members' }))).toEqual({ kind: 'full' });
    expect(inviteOutcome(api(503, 'UNAVAILABLE'))).toEqual({ kind: 'unreachable' });
    expect(inviteOutcome(new Error('offline'))).toEqual({ kind: 'unreachable' });
  });
});

describe('a refused redeem', () => {
  it('an address with an account signs in instead', () => {
    expect(redeemFailure(api(409, 'CONFLICT', { reason: 'ACCOUNT_EXISTS' }))).toEqual({ kind: 'accountExists' });
  });
  it('changed terms, a short password, a dead link', () => {
    expect(redeemFailure(api(409, 'TERMS_VERSION_STALE', { current: '2026-12-01' }))).toEqual({ kind: 'termsStale', current: '2026-12-01' });
    expect(redeemFailure(api(422, 'VALIDATION_FAILED'))).toEqual({ kind: 'password' });
    expect(redeemFailure(gone('used'))).toEqual({ kind: 'outcome', outcome: { kind: 'gone', state: 'used' } });
  });
});

describe('days to accept and where it lands', () => {
  const expires = '2026-12-10T10:00:00.000Z';
  it('counts whole days from the last send (the link lives 7 days)', () => {
    expect(daysToAccept(expires, Date.parse('2026-12-03T10:00:00.000Z'))).toBe(0);
    expect(daysToAccept(expires, Date.parse('2026-12-06T12:00:00.000Z'))).toBe(3);
    expect(daysToAccept(expires, Date.parse('2026-12-20T00:00:00.000Z'))).toBe(7);
    expect(daysToAccept(expires, Date.parse('2026-12-01T00:00:00.000Z'))).toBe(0);
  });
  it('a submitter lands on Expenses (DR2); anyone else on the firm home', () => {
    expect(landingPath('p-1', 'SUBMITTER')).toBe('/p/p-1/expenses');
    expect(landingPath('p-1', 'BOOKKEEPER')).toBe('/p/p-1');
    expect(landingPath('p-1', 'OWNER')).toBe('/p/p-1');
  });
});
