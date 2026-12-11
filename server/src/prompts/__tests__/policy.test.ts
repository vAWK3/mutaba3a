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
