import { describe, expect, it } from 'vitest';
import { applyPromptAnswer, promptPolicy, promptView } from '../../prompts/policy.js';

/** MUT-1224 (plan §1.8): `ignored` on any ADR-383 key: 3-day hide without spending a show; a second one is a stop. */
const AT = new Date('2026-12-04T12:00:00Z');
const DAY = 86_400_000;

describe('ignored', () => {
  it('first ignored hides 3 days and keeps the show count; a second (after it showed again) ends it', () => {
    const policy = promptPolicy('feature.scan')!;
    const first = applyPromptAnswer({}, 'feature.scan', policy, 'ignored', AT);
    if (first.kind !== 'ok') throw new Error('expected ok');
    expect(first.state).toEqual({ timesShown: 0, hiddenUntil: new Date(AT.getTime() + 3 * DAY).toISOString(), lastAnswer: 'ignored', stoppedAt: null });
    expect(promptView(first.state, policy, new Date(AT.getTime() + 2 * DAY)).due).toBe(false);
    expect(promptView(first.state, policy, new Date(AT.getTime() + 3 * DAY + 1)).due).toBe(true);

    // Inside the hide it is not due: a repeated ignored changes nothing.
    const repeat = applyPromptAnswer(first.stored, 'feature.scan', policy, 'ignored', new Date(AT.getTime() + DAY));
    if (repeat.kind !== 'ok') throw new Error('expected ok');
    expect(repeat.state).toEqual(first.state);

    const later = new Date(AT.getTime() + 4 * DAY);
    const second = applyPromptAnswer(first.stored, 'feature.scan', policy, 'ignored', later);
    if (second.kind !== 'ok') throw new Error('expected ok');
    expect(second.state).toMatchObject({ lastAnswer: 'ignored', stoppedAt: later.toISOString() });
    expect(promptView(second.state, policy, later).due).toBe(false);
  });

  it('any key takes it, whatever its policy answers (rhythm, the back-off line)', () => {
    for (const key of ['rhythm', 'backoff.period', 'notifications']) {
      const result = applyPromptAnswer(null, key, promptPolicy(key)!, 'ignored', AT);
      expect(result.kind, key).toBe('ok');
    }
  });
});
