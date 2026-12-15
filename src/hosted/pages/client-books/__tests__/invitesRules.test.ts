import { describe, expect, it } from 'vitest';
import { ApiError, type AccountantInviteRow } from '../../../api/client';
import { actionOf, coolOffEnds, filterInvites, inviteCounts, isOwnAddress, retryAfterOf, sendRefusalOf, shownInvites, sortInvites, waitingCount } from '../invitesRules';

/** MUT-2002 (MUT-1425 R2): the Invites tab's rules. */
const NOW = new Date('2026-12-15T10:00:00.000Z');
const row = (over: Partial<AccountantInviteRow>): AccountantInviteRow => ({
  id: 'r1', direction: 'outgoing', name: 'amal@example.ps', email: 'amal@example.ps', profileNames: [], status: 'pending',
  createdAt: '2026-12-14T09:00:00.000Z', expiresAt: '2026-12-28T09:00:00.000Z', respondedAt: null, ...over,
});

describe('which rows show, in which order', () => {
  const rows = [
    row({ id: 'old', status: 'accepted', createdAt: '2026-12-01T09:00:00.000Z' }),
    row({ id: 'out', createdAt: '2026-12-13T09:00:00.000Z' }),
    row({ id: 'in', direction: 'incoming', createdAt: '2026-12-10T09:00:00.000Z' }),
    row({ id: 'gone', status: 'cancelled' }),
    row({ id: 'declined', status: 'declined', respondedAt: '2026-12-12T09:00:00.000Z', createdAt: '2026-12-11T09:00:00.000Z' }),
  ];

  it('drops cancelled requests at once', () => {
    expect(shownInvites(rows).map((r) => r.id)).not.toContain('gone');
  });

  it('puts what waits for the accountant first, then what they sent, then history, each newest first', () => {
    expect(sortInvites(shownInvites(rows)).map((r) => r.id)).toEqual(['in', 'out', 'declined', 'old']);
  });

  it('filters by direction and counts each', () => {
    const shown = shownInvites(rows);
    expect(filterInvites(shown, 'in').map((r) => r.id)).toEqual(['in']);
    expect(filterInvites(shown, 'out').map((r) => r.id).sort()).toEqual(['declined', 'old', 'out']);
    expect(filterInvites(shown, 'all')).toHaveLength(4);
    expect(inviteCounts(rows)).toEqual({ all: 4, in: 1, out: 3 });
  });

  it('counts the tab: pending both ways, nothing answered', () => {
    expect(waitingCount(rows)).toBe(2);
    expect(waitingCount([])).toBe(0);
  });
});

describe('the row action', () => {
  it('an incoming invite waiting is answered', () => {
    expect(actionOf(row({ direction: 'incoming' }), NOW)).toEqual({ kind: 'answer' });
    expect(actionOf(row({ direction: 'incoming', status: 'declined' }), NOW)).toEqual({ kind: 'none' });
  });

  it('an outgoing pending request is cancelled, and sent again only after three days', () => {
    // sent 2026-12-14 (expires 14 days on): one day old
    expect(actionOf(row({}), NOW)).toEqual({ kind: 'cancel', resendable: false });
    // sent 2026-12-11: four days old
    expect(actionOf(row({ expiresAt: '2026-12-25T09:00:00.000Z' }), NOW)).toEqual({ kind: 'cancel', resendable: true });
  });

  it('an expired request is sent again', () => {
    expect(actionOf(row({ status: 'expired' }), NOW)).toEqual({ kind: 'resend' });
  });

  it('a declined request waits seven days, then is asked afresh', () => {
    const declined = row({ status: 'declined', respondedAt: '2026-12-12T09:00:00.000Z' });
    expect(coolOffEnds(declined)?.toISOString()).toBe('2026-12-19T09:00:00.000Z');
    expect(actionOf(declined, NOW)).toEqual({ kind: 'wait', until: new Date('2026-12-19T09:00:00.000Z') });
    expect(actionOf(declined, new Date('2026-12-20T09:00:00.000Z'))).toEqual({ kind: 'again' });
  });

  it('an accepted request has none', () => {
    expect(actionOf(row({ status: 'accepted' }), NOW)).toEqual({ kind: 'none' });
  });
});

describe('what a refused send says', () => {
  const api = (status: number, code: string, details: unknown = null) => new ApiError(status, code as never, code, details);

  it('names the wait of a 429, as a moment', () => {
    const refusal = sendRefusalOf(api(429, 'RATE_LIMITED', { retryAfterSeconds: 3600 }), NOW);
    expect(refusal.key).toBe('hosted.invites.errors.limitedUntil');
    expect(refusal.retryAt?.toISOString()).toBe('2026-12-15T11:00:00.000Z');
  });

  it('says plainly when a 429 names no wait', () => {
    expect(sendRefusalOf(api(429, 'RATE_LIMITED'), NOW)).toEqual({ key: 'hosted.desk.errors.rateLimited' });
    expect(retryAfterOf(new Error('x'))).toBeNull();
  });

  it('asks the desk to read again when the approval is gone', () => {
    expect(sendRefusalOf(api(403, 'ACCOUNTANT_NOT_APPROVED'), NOW)).toEqual({ key: 'hosted.desk.errors.notApproved', refetch: true });
  });

  it('refuses a throwaway address, an unreachable server, anything else', () => {
    expect(sendRefusalOf(api(422, 'VALIDATION_FAILED', { reason: 'ADDRESS_REFUSED' }), NOW).key).toBe('hosted.desk.errors.addressRefused');
    expect(sendRefusalOf(api(0, 'NETWORK'), NOW).key).toBe('hosted.sharing.invite.errors.unreachable');
    expect(sendRefusalOf(new Error('boom'), NOW).key).toBe('hosted.desk.errors.failed');
  });

  it('knows the accountant’s own address, whatever its case', () => {
    expect(isOwnAddress(' Rana@Firm.ps ', 'rana@firm.ps')).toBe(true);
    expect(isOwnAddress('amal@example.ps', 'rana@firm.ps')).toBe(false);
  });
});
