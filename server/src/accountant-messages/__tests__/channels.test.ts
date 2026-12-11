import { describe, expect, it } from 'vitest';
import { channelPlanFor, channelsUsed, retryable, type RecipientFacts } from '../channels.js';

/** MUT-981 (ADR draft C): which channels one owner gets. The app always; push with a phone; email without one or unclaimed. */
const NOW = new Date('2026-12-03T10:00:00Z');
const base: RecipientFacts = { active: true, hasPush: true, claimed: true, muted: false, mailWanted: true, hasEmail: true };
const plan = (over: Partial<RecipientFacts>, sendableAt = NOW) => Object.fromEntries(channelPlanFor({ ...base, ...over }, NOW, sendableAt).map((p) => [p.channel, `${p.status}${p.reason ? ` ${p.reason}` : ''}`]));

describe('the channel matrix', () => {
  it('app with push (claimed): app and push, no email', () => {
    expect(plan({})).toEqual({ APP: 'SENT', PUSH: 'SKIPPED MUTED', EMAIL: 'SKIPPED MUTED' });
  });
  it('app with no push: app and email', () => {
    expect(plan({ hasPush: false })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED NO_DEVICE', EMAIL: 'PENDING' });
  });
  it('an unclaimed account: email too, even with a push token', () => {
    expect(plan({ claimed: false, hasPush: false })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED NO_DEVICE', EMAIL: 'PENDING' });
    expect(plan({ claimed: false })).toEqual({ APP: 'SENT', PUSH: 'PENDING', EMAIL: 'PENDING' });
  });
  it('a muted client: the app only, never push or email (MUT-1712)', () => {
    expect(plan({ hasPush: false, muted: true })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED MUTED', EMAIL: 'SKIPPED MUTED' });
    expect(plan({ muted: true })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED MUTED', EMAIL: 'SKIPPED MUTED' });
  });
  it('accountant notices mail off (MUT-615), or no address: no email', () => {
    expect(plan({ hasPush: false, mailWanted: false })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED NO_DEVICE', EMAIL: 'SKIPPED MAIL_OFF' });
    expect(plan({ hasPush: false, hasEmail: false })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED NO_DEVICE', EMAIL: 'SKIPPED NO_EMAIL' });
  });
  it('an inactive account: the app row only', () => {
    expect(plan({ active: false })).toEqual({ APP: 'SENT', PUSH: 'SKIPPED INACTIVE', EMAIL: 'SKIPPED INACTIVE' });
  });
  it('in quiet hours push and email wait until 08:30; the app row lands at once', () => {
    const morning = new Date('2026-12-04T06:30:00Z');
    const rows = channelPlanFor({ ...base, claimed: false }, NOW, morning);
    expect(rows.find((r) => r.channel === 'APP')).toMatchObject({ status: 'SENT', notBefore: null });
    for (const c of ['PUSH', 'EMAIL']) expect(rows.find((r) => r.channel === c)).toMatchObject({ status: 'PENDING', reason: 'QUIET_HOURS_DEFERRED', notBefore: morning });
  });
  it('the Check row lists what is not skipped; a suppressed address is never retried', () => {
    expect(channelsUsed(channelPlanFor({ ...base, hasPush: false }, NOW, NOW))).toEqual(['app', 'email']);
    expect(retryable('SUPPRESSED')).toBe(false);
    expect(retryable('PROVIDER_ERROR')).toBe(true);
  });
});
