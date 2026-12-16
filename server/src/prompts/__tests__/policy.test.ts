import { describe, expect, it } from 'vitest';
import { applyPromptAnswer, promptPolicy, promptView, resolvePrompt, type PromptAnswer } from '../policy.js';

/** MUT-603 (ADR-383): one soft-ask policy table, generalising the passkey prompt. */
const T0 = new Date('2026-12-03T10:00:00.000Z');
const DAY = 86_400_000;

function answer(stored: unknown, key: string, a: PromptAnswer, at = T0) {
  const result = applyPromptAnswer(stored, key, promptPolicy(key)!, a, at);
  if (result.kind !== 'ok') throw new Error('invalid');
  return result;
}

describe('the policy table', () => {
  it.each([
    ['rhythm', 'profile', 30, 3],
    ['inviteAccountant', 'profile', 30, 3],
    ['notifications', 'user', 14, 3],
    ['dailyCheckin', 'user', 14, 3],
    ['feature.bank-texts', 'user', 30, 3],
    ['backoff.receipts', 'user', 0, null],
  ] as const)('%s: %s scope, later hides %i days, at most %s answers', (key, scope, hideDays, maxShows) => {
    expect(promptPolicy(key)).toMatchObject({ scope, hideDays, maxShows });
  });

  it('refuses unknown keys', () => {
    for (const key of ['passkey', 'backoff.unknown', 'feature.', 'feature.UPPER', '__proto__', 'toString']) expect(promptPolicy(key)).toBeNull();
  });
});

describe('answers', () => {
  it('later hides it for the key’s days, then it is due again', () => {
    const { stored } = answer(null, 'notifications', 'later');
    const policy = promptPolicy('notifications')!;
    expect(promptView(resolvePrompt(stored, 'notifications'), policy, new Date(T0.getTime() + 13 * DAY)).due).toBe(false);
    expect(promptView(resolvePrompt(stored, 'notifications'), policy, new Date(T0.getTime() + 14 * DAY + 1)).due).toBe(true);
  });

  it('three answers and it never shows again', () => {
    let stored: unknown = null;
    for (let i = 0; i < 3; i += 1) stored = answer(stored, 'rhythm', 'later', new Date(T0.getTime() + i * 31 * DAY)).stored;
    const later = new Date(T0.getTime() + 200 * DAY);
    expect(promptView(resolvePrompt(stored, 'rhythm'), promptPolicy('rhythm')!, later)).toMatchObject({ timesShown: 3, due: false });
  });

  it('"I don’t have an accountant" stops the invite offer for good', () => {
    const { stored, state } = answer(null, 'inviteAccountant', 'stop');
    expect(state.stoppedAt).toBe(T0.toISOString());
    expect(promptView(resolvePrompt(stored, 'inviteAccountant'), promptPolicy('inviteAccountant')!, new Date(T0.getTime() + 400 * DAY)).due).toBe(false);
  });

  it('an answer to an ask that is not due changes nothing (a second device)', () => {
    const first = answer(null, 'notifications', 'later');
    const second = answer(first.stored, 'notifications', 'later', new Date(T0.getTime() + 60_000));
    expect(second.state).toEqual(first.state);
  });

  it('an answer the key doesn’t take is refused', () => {
    expect(applyPromptAnswer(null, 'notifications', promptPolicy('notifications')!, 'fewer', T0)).toEqual({ kind: 'invalid_answer' });
  });

  it('the back-off line records every answer, and keeps other keys', () => {
    const one = answer({ notifications: { timesShown: 1 } }, 'backoff.receipts', 'fewer');
    const two = answer(one.stored, 'backoff.receipts', 'turn_off', new Date(T0.getTime() + 60_000));
    expect(two.state).toMatchObject({ timesShown: 2, lastAnswer: 'turn_off', stoppedAt: null });
    expect(resolvePrompt(two.stored, 'notifications').timesShown).toBe(1);
  });

  it('reads malformed state as never asked', () => {
    expect(resolvePrompt({ rhythm: { timesShown: -2, hiddenUntil: 'soon', lastAnswer: 'maybe' } }, 'rhythm')).toEqual({ timesShown: 0, hiddenUntil: null, lastAnswer: null, stoppedAt: null });
    expect(resolvePrompt('junk', 'rhythm').timesShown).toBe(0);
  });
});

/** MUT-1432: the empty-page guide row's Hide, one key per page, a stop that Undo clears. */
describe('emptyGuide keys', () => {
  it.each(['income', 'expenses', 'customers', 'bills', 'reports'])('emptyGuide.%s is a person key that takes stop and undo, never later', (page) => {
    const key = `emptyGuide.${page}`;
    expect(promptPolicy(key)).toMatchObject({ scope: 'user', maxShows: null, answers: ['stop', 'undo'], stops: ['stop'] });
    expect(applyPromptAnswer(null, key, promptPolicy(key)!, 'later', T0)).toEqual({ kind: 'invalid_answer' });
  });

  it('refuses a page that has no such family member', () => {
    for (const key of ['emptyGuide.', 'emptyGuide.home', 'emptyGuide.Income', 'emptyGuide']) expect(promptPolicy(key)).toBeNull();
  });

  it('stop hides it for good, undo brings it back, a second stop hides it again', () => {
    const key = 'emptyGuide.expenses';
    const policy = promptPolicy(key)!;
    const stopped = answer(null, key, 'stop');
    expect(promptView(resolvePrompt(stopped.stored, key), policy, T0).due).toBe(false);
    const undone = answer(stopped.stored, key, 'undo', new Date(T0.getTime() + 1000));
    expect(undone.state).toMatchObject({ lastAnswer: 'undo', stoppedAt: null });
    expect(promptView(resolvePrompt(undone.stored, key), policy, T0).due).toBe(true);
    expect(promptView(resolvePrompt(answer(undone.stored, key, 'stop').stored, key), policy, T0).due).toBe(false);
  });

  it('undo is not an answer the other keys take', () => {
    expect(applyPromptAnswer(null, 'notifications', promptPolicy('notifications')!, 'undo', T0)).toEqual({ kind: 'invalid_answer' });
  });
});

/** MUT-1647 (ADR-383 extended): a soft ask may count its shows per rolling window and spend each approach once in it. */
describe('windowed keys (receiptAi)', () => {
  const key = 'receiptAi';
  const policy = promptPolicy(key)!;
  const at = (days: number) => new Date(T0.getTime() + days * DAY);
  const spend = (stored: unknown, a: PromptAnswer, approach: string | undefined, when: Date) => {
    const result = applyPromptAnswer(stored, key, policy, a, when, approach);
    if (result.kind !== 'ok') throw new Error('invalid');
    return result.stored;
  };
  const raw = (stored: unknown) => (stored as Record<string, Record<string, unknown>>)[key]!;

  it('P1: a person key, 3 shows in a 365-day window, later/accept/turn_off, nothing stops it for good', () => {
    expect(policy).toMatchObject({ scope: 'user', hideDays: 3, maxShows: 3, windowDays: 365, answers: ['later', 'accept', 'turn_off'], stops: [] });
  });

  it('a show starts the window, spends one and records the approach and when', () => {
    const stored = spend(null, 'later', 'start', T0);
    expect(raw(stored)).toMatchObject({ timesShown: 1, windowStartedAt: T0.toISOString(), lastShownAt: T0.toISOString(), used: ['start'], lastAnswer: 'later', stoppedAt: null });
    expect(resolvePrompt(stored, key).windowStartedAt).toBe(T0.toISOString());
  });

  it('each approach spends once a window: a second answer for the same approach changes nothing', () => {
    const once = spend(null, 'later', 'start', T0);
    expect(spend(once, 'accept', 'start', at(1))).toEqual(once);
  });

  it('P7: three shows, whatever the answers, and nothing more is spent in the window', () => {
    let stored = spend(null, 'later', 'start', T0);
    stored = spend(stored, 'accept', 'review', at(3));
    stored = spend(stored, 'later', 'home', at(17));
    expect(raw(stored).timesShown).toBe(3);
    expect(promptView(resolvePrompt(stored, key), policy, at(30)).due).toBe(false);
    expect(spend(stored, 'later', 'other', at(40))).toEqual(stored);
  });

  it('P2: the first show after the window ends starts a new one, its count and approaches cleared', () => {
    let stored = spend(null, 'later', 'start', T0);
    stored = spend(stored, 'later', 'review', at(3));
    stored = spend(stored, 'later', 'home', at(17));
    expect(promptView(resolvePrompt(stored, key), policy, at(365)).due).toBe(true);
    expect(promptView(resolvePrompt(stored, key), policy, at(365)).timesShown).toBe(0);
    stored = spend(stored, 'later', 'start', at(366));
    expect(raw(stored)).toMatchObject({ timesShown: 1, windowStartedAt: at(366).toISOString(), used: ['start'] });
  });

  it('P9: turn_off spends no show, records when, and is taken even with the shows spent', () => {
    let stored = spend(null, 'accept', 'start', T0);
    stored = spend(stored, 'turn_off', undefined, at(2));
    expect(raw(stored)).toMatchObject({ timesShown: 1, offAt: at(2).toISOString(), lastAnswer: 'turn_off', used: ['start'] });
    stored = spend(stored, 'later', 'review', at(40));
    stored = spend(stored, 'later', 'home', at(60));
    stored = spend(stored, 'turn_off', undefined, at(70));
    expect(raw(stored)).toMatchObject({ timesShown: 3, offAt: at(70).toISOString() });
  });

  it('later hides it the key’s 3 days', () => {
    const stored = spend(null, 'later', 'start', T0);
    expect(raw(stored).hiddenUntil).toBe(at(3).toISOString());
  });

  it('a key without a window reads no window field (the wire shape of the other asks is unchanged)', () => {
    const stored = answer(null, 'notifications', 'later');
    expect('windowStartedAt' in resolvePrompt(stored, 'notifications')).toBe(false);
  });
});
