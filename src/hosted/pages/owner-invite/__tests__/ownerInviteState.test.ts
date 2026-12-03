import { describe, expect, it } from 'vitest';
import { ApiError, type OwnerInviteCheck } from '../../../api/client';
import { acceptRefusal, ownerInviteView, ownerSignupFailure } from '../ownerInviteState';

/** MUT-1099 (ux.md F-3): the `/owner-invite` page's states. */
const check = (over: Partial<OwnerInviteCheck> = {}): OwnerInviteCheck => ({
  kind: 'CO_OWNER',
  profileName: 'S&H',
  inviterName: 'Basel Sader',
  maskedEmail: 'r•••@studio.ps',
  state: 'open',
  expiresAt: '2026-12-17T09:00:00.000Z',
  termsVersion: '2026-11-01',
  ...over,
});
const ok = (data: OwnerInviteCheck) => ({ status: 'success' as const, data });
const err = (status: number, code: string, details: unknown = null) => new ApiError(status, code as never, code, details);

describe('ownerInviteView', () => {
  it('checking until both the check and the session answer', () => {
    expect(ownerInviteView({ check: { status: 'pending' }, signedIn: false, signingUp: false, outcome: null }).kind).toBe('checking');
    expect(ownerInviteView({ check: ok(check()), signedIn: null, signingUp: false, outcome: null }).kind).toBe('checking');
  });

  it('signed out: invite, or signup after Create an account; a handover request never offers signup', () => {
    expect(ownerInviteView({ check: ok(check()), signedIn: false, signingUp: false, outcome: null }).kind).toBe('invite');
    expect(ownerInviteView({ check: ok(check()), signedIn: false, signingUp: true, outcome: null }).kind).toBe('signup');
    expect(ownerInviteView({ check: ok(check({ kind: 'HANDOVER' })), signedIn: false, signingUp: true, outcome: null }).kind).toBe('invite');
  });

  it('signed in: accept', () => {
    expect(ownerInviteView({ check: ok(check()), signedIn: true, signingUp: false, outcome: null }).kind).toBe('accept');
  });

  it('ended (expired), gone (cancelled, declined, used), unreachable', () => {
    expect(ownerInviteView({ check: ok(check({ state: 'expired' })), signedIn: true, signingUp: false, outcome: null }).kind).toBe('ended');
    for (const reason of ['INVITE_CANCELLED', 'INVITE_DECLINED', 'INVITE_USED', 'INVITE_NOT_FOUND']) {
      expect(ownerInviteView({ check: { status: 'error', error: err(404, 'NOT_FOUND', { reason }) }, signedIn: false, signingUp: false, outcome: null }).kind).toBe('gone');
    }
    expect(ownerInviteView({ check: { status: 'error', error: new TypeError('offline') }, signedIn: false, signingUp: false, outcome: null }).kind).toBe('unreachable');
    expect(ownerInviteView({ check: { status: 'error', error: err(429, 'RATE_LIMITED') }, signedIn: false, signingUp: false, outcome: null }).kind).toBe('unreachable');
  });

  it('an outcome wins', () => {
    expect(ownerInviteView({ check: ok(check()), signedIn: true, signingUp: false, outcome: { kind: 'declined' } }).kind).toBe('declined');
  });
});

describe('acceptRefusal', () => {
  it('maps the refusals to states or inline lines', () => {
    expect(acceptRefusal(err(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 'r•••@studio.ps' }))).toEqual({ kind: 'outcome', outcome: { kind: 'mismatch', maskedEmail: 'r•••@studio.ps' } });
    expect(acceptRefusal(err(409, 'CONFLICT', { reason: 'ALREADY_OWNER' }))).toEqual({ kind: 'outcome', outcome: { kind: 'already' } });
    expect(acceptRefusal(err(404, 'NOT_FOUND', { reason: 'INVITE_EXPIRED' }))).toEqual({ kind: 'outcome', outcome: { kind: 'ended' } });
    expect(acceptRefusal(err(404, 'NOT_FOUND', { reason: 'INVITE_CANCELLED' }))).toEqual({ kind: 'outcome', outcome: { kind: 'gone' } });
    expect(acceptRefusal(err(409, 'PLAN_LIMIT', { cap: 1 }))).toEqual({ kind: 'inline', key: 'hosted.ownerInvite.planLimit', vars: { n: '1' } });
    expect(acceptRefusal(err(409, 'CONFLICT', { reason: 'PROFILE_LIMIT' }))).toEqual({ kind: 'inline', key: 'hosted.ownerInvite.profileLimit' });
    expect(acceptRefusal(new TypeError('offline'))).toBeNull();
  });
});

describe('ownerSignupFailure', () => {
  it('maps the signup refusals', () => {
    expect(ownerSignupFailure(err(409, 'CONFLICT', { reason: 'ACCOUNT_EXISTS' }))).toEqual({ kind: 'outcome', outcome: { kind: 'exists' } });
    expect(ownerSignupFailure(err(409, 'CONFLICT', { reason: 'OWNER_LIMIT' }))).toEqual({ kind: 'outcome', outcome: { kind: 'gone' } });
    expect(ownerSignupFailure(err(409, 'TERMS_VERSION_STALE', { current: 'v2' }))).toEqual({ kind: 'termsStale', current: 'v2' });
    expect(ownerSignupFailure(err(403, 'CHECK_FAILED'))).toEqual({ kind: 'checkFailed' });
    expect(ownerSignupFailure(err(422, 'VALIDATION_FAILED'))).toEqual({ kind: 'password' });
  });
});
