import { describe, expect, it } from 'vitest';
import { applyPromptAnswer, promptPolicy, promptView, resolvePrompt } from '../../prompts/policy.js';
import { inviteAccountantEligible, type InviteAccountantFacts, type InviteAccountantProfile } from '../eligibility.js';
import { momentEntry } from '../catalog.js';

/** MUT-609: the vectors of `inviteAccountantEligible`, one condition at a time, and the three answers' state. */
const NOW = new Date('2026-11-27T09:00:00Z');
const DAY = 86_400_000;
const OWNED: InviteAccountantProfile = { profileType: 'BUSINESS', owned: true };
/** A MONTHLY profile on the 27th: the period ends on the 30th (4 days), the last one ended on 31 Oct (27 days ago). */
const FACTS: InviteAccountantFacts = {
  entries: 20,
  accountCreatedAt: new Date(NOW.getTime() - 30 * DAY),
  hasLiveGrant: false,
  today: '2026-11-27',
  currentPeriodEnd: '2026-11-30',
  previousPeriodEnd: '2026-10-31',
  lastPeriodDownloadAt: null,
};
const eligible = (facts: Partial<InviteAccountantFacts> = {}, profile: InviteAccountantProfile = OWNED, now = NOW) => inviteAccountantEligible(profile, { ...FACTS, ...facts }, now);

describe('catalog entry', () => {
  it('is a discovery moment of the accountant group, decided by the server, with the goal and window the ticket names', () => {
    expect(momentEntry('ask.invite_accountant')).toMatchObject({
      class: 'discovery',
      group: 'accountant',
      goal: 'accountant_invited',
      goalWindowDays: 14,
      surfaces: ['phone', 'portal'],
      interrupting: true,
      source: { kind: 'prompt', key: 'inviteAccountant', scope: 'profile' },
    });
    expect(momentEntry('ask.invite_accountant')!.source).not.toHaveProperty('needsCandidate');
    expect(promptPolicy('inviteAccountant')).toMatchObject({ maxShows: 3 });
  });
});

describe('inviteAccountantEligible', () => {
  it('is eligible in the last 5 days of the period with 20 entries on an owned Business profile', () => {
    expect(eligible()).toBe(true);
  });

  it('needs 20 entries', () => {
    expect(eligible({ entries: 19 })).toBe(false);
    expect(eligible({ entries: 20 })).toBe(true);
  });

  it('refuses a profile that is not an owned Business profile', () => {
    expect(eligible({}, { profileType: 'PERSONAL', owned: true })).toBe(false);
    expect(eligible({}, { profileType: null, owned: true })).toBe(false);
    expect(eligible({}, { profileType: 'BUSINESS', owned: false })).toBe(false);
  });

  it('refuses a profile already shared with an accountant (active, or a pending invite that has not expired)', () => {
    expect(eligible({ hasLiveGrant: true })).toBe(false);
  });

  it('never comes in the account’s first 7 days', () => {
    expect(eligible({ accountCreatedAt: new Date(NOW.getTime() - 6 * DAY) })).toBe(false);
    expect(eligible({ accountCreatedAt: new Date(NOW.getTime() - 7 * DAY) })).toBe(true);
  });

  it('the period end window is the last 5 days (the period’s last day included)', () => {
    expect(eligible({ today: '2026-11-26' })).toBe(true);
    expect(eligible({ today: '2026-11-30' })).toBe(true);
    expect(eligible({ today: '2026-11-25' })).toBe(false);
  });

  it('the start window is the first 10 days of the next period', () => {
    const base = { currentPeriodEnd: '2026-12-31', previousPeriodEnd: '2026-11-30' };
    expect(eligible({ ...base, today: '2026-12-01' })).toBe(true);
    expect(eligible({ ...base, today: '2026-12-10' })).toBe(true);
    expect(eligible({ ...base, today: '2026-12-11' })).toBe(false);
  });

  it('with no filing period only a recent period download opens it', () => {
    const none = { currentPeriodEnd: null, previousPeriodEnd: null };
    expect(eligible(none)).toBe(false);
    expect(eligible({ ...none, lastPeriodDownloadAt: new Date(NOW.getTime() - DAY) })).toBe(true);
  });

  it('within 2 days after a period download, outside any period window', () => {
    const mid = { today: '2026-11-15' };
    expect(eligible(mid)).toBe(false);
    expect(eligible({ ...mid, lastPeriodDownloadAt: new Date(NOW.getTime() - 2 * DAY) })).toBe(true);
    expect(eligible({ ...mid, lastPeriodDownloadAt: new Date(NOW.getTime() - 2 * DAY - 1) })).toBe(false);
  });

  it('the 7-day rule and the 20 entries apply to the download window too', () => {
    const download = { today: '2026-11-15', lastPeriodDownloadAt: new Date(NOW.getTime() - DAY) };
    expect(eligible({ ...download, accountCreatedAt: new Date(NOW.getTime() - 2 * DAY) })).toBe(false);
    expect(eligible({ ...download, entries: 3 })).toBe(false);
  });
});

describe('the three answers on the ADR-383 `inviteAccountant` state', () => {
  const policy = promptPolicy('inviteAccountant')!;
  const answer = (stored: unknown, a: 'later' | 'accept' | 'stop' | 'ignored', at: Date) => {
    const result = applyPromptAnswer(stored, 'inviteAccountant', policy, a, at);
    if (result.kind !== 'ok') throw new Error('invalid');
    return result.stored;
  };
  const view = (stored: unknown, at: Date) => promptView(resolvePrompt(stored, 'inviteAccountant'), policy, at);

  it('Not now (later) hides it until the next period (30 days)', () => {
    const stored = answer({}, 'later', NOW);
    expect(view(stored, NOW).due).toBe(false);
    expect(view(stored, new Date(NOW.getTime() + 29 * DAY)).due).toBe(false);
    expect(view(stored, new Date(NOW.getTime() + 30 * DAY)).due).toBe(true);
  });

  it('I don’t have an accountant (stop) ends it for good and is what the quiet row reads', () => {
    const stored = answer({}, 'stop', NOW);
    expect(view(stored, new Date(NOW.getTime() + 400 * DAY))).toMatchObject({ due: false, lastAnswer: 'stop' });
  });

  it('Invite (accept) ends it', () => {
    expect(view(answer({}, 'accept', NOW), new Date(NOW.getTime() + 400 * DAY))).toMatchObject({ due: false, lastAnswer: 'accept' });
  });

  it('three offers ever: Not now twice and an ignored close are the three, however each ended', () => {
    let stored = answer({}, 'later', NOW);
    const second = new Date(NOW.getTime() + 31 * DAY);
    stored = answer(stored, 'later', second);
    const third = new Date(second.getTime() + 31 * DAY);
    expect(view(stored, third).due).toBe(true);
    stored = answer(stored, 'ignored', third);
    expect(view(stored, third)).toMatchObject({ timesShown: 3, due: false });
    expect(view(stored, new Date(third.getTime() + 400 * DAY)).due).toBe(false);
  });

  it('an ignored close spends one offer and hides it a period (not the generic 3 days)', () => {
    const stored = answer({}, 'ignored', NOW);
    expect(view(stored, NOW)).toMatchObject({ timesShown: 1, due: false, lastAnswer: 'ignored', stoppedAt: null });
    expect(view(stored, new Date(NOW.getTime() + 4 * DAY)).due).toBe(false);
    expect(view(stored, new Date(NOW.getTime() + 30 * DAY)).due).toBe(true);
  });
});
