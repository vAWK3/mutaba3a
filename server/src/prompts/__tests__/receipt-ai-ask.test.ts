import { describe, expect, it } from 'vitest';
import { applyPromptAnswer, promptPolicy, type PromptAnswer } from '../policy.js';
import { approachOfMoment, momentOfApproach, nextReceiptAiAsk, receiptAiAskOf, receiptAiAskStateOf, RECEIPT_AI_ASK_KEY, type ReceiptAiAskFacts } from '../receipt-ai-ask.js';

/**
 * MUT-1647 (brief §4.1 S4, test plan 1.10): which of the three approaches (start → review → home) is due, from the
 * person's `users.prompts.receiptAi` state and two facts. Pure.
 */
const T0 = new Date('2026-12-14T08:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(T0.getTime() + days * DAY);
const OPEN: ReceiptAiAskFacts = { askable: true, reviewRoom: true };
const policy = promptPolicy(RECEIPT_AI_ASK_KEY)!;

function answer(stored: unknown, a: PromptAnswer, approach: string | undefined, when: Date): unknown {
  const result = applyPromptAnswer(stored, RECEIPT_AI_ASK_KEY, policy, a, when, approach);
  if (result.kind !== 'ok') throw new Error('invalid');
  return result.stored;
}
const next = (stored: unknown, when: Date, facts: ReceiptAiAskFacts = OPEN) => receiptAiAskOf(stored, facts, when);

describe('which approach is due', () => {
  it('O8/P3: a person never asked, AI off: start, at once', () => {
    expect(next(null, T0)).toBe('start');
  });

  it('P3/P4: after start, review waits 3 days, then is due', () => {
    const stored = answer(null, 'later', 'start', T0);
    expect(next(stored, at(2.9))).toBeNull();
    expect(next(stored, at(3))).toBe('review');
  });

  it('P5: after review, home waits 14 days', () => {
    let stored = answer(null, 'later', 'start', T0);
    stored = answer(stored, 'later', 'review', at(5));
    expect(next(stored, at(18.9))).toBeNull();
    expect(next(stored, at(19))).toBe('home');
  });

  it('P6: review due 30 days with no document to show it on: home goes first, review stays third', () => {
    let stored = answer(null, 'later', 'start', T0);
    expect(next(stored, at(32.9))).toBe('review');
    expect(next(stored, at(33))).toBe('home');
    stored = answer(stored, 'later', 'home', at(33));
    expect(next(stored, at(35.9))).toBeNull();
    expect(next(stored, at(36))).toBe('review');
  });

  it('P7: three shows in the window, whatever the answers: nothing until the window ends', () => {
    let stored = answer(null, 'accept', 'start', T0);
    stored = answer(stored, 'later', 'review', at(4));
    stored = answer(stored, 'later', 'home', at(20));
    expect(next(stored, at(200))).toBeNull();
    expect(next(stored, at(364.9))).toBeNull();
  });

  it('P18: a new window 12 months after the first ask starts again at start, with no gap', () => {
    let stored = answer(null, 'later', 'start', T0);
    stored = answer(stored, 'later', 'review', at(4));
    stored = answer(stored, 'later', 'home', at(360));
    expect(next(stored, at(365))).toBe('start');
    expect(receiptAiAskStateOf(stored, at(365))).toMatchObject({ timesShown: 0, used: [] });
  });

  it('P8: accept, then AI turned off in Settings 2 days later: nothing for 30 days, then the next unused approach', () => {
    let stored = answer(null, 'accept', 'start', T0);
    stored = answer(stored, 'turn_off', undefined, at(2));
    expect(next(stored, at(31.9))).toBeNull();
    expect(next(stored, at(32))).toBe('review');
  });

  it('P8: the 30 quiet days hold across a new window too', () => {
    let stored = answer(null, 'later', 'start', T0);
    stored = answer(stored, 'turn_off', undefined, at(360));
    expect(next(stored, at(366))).toBeNull();
    expect(next(stored, at(390))).toBe('start');
  });

  it('P9: turn_off spends no show', () => {
    const stored = answer(answer(null, 'later', 'start', T0), 'turn_off', undefined, at(1));
    expect(receiptAiAskStateOf(stored, at(1)).timesShown).toBe(1);
  });

  it('P10/O9: AI on (not askable): never due, and the state is not touched', () => {
    expect(next(null, T0, { askable: false, reviewRoom: true })).toBeNull();
  });

  it('P11: the old offer column is not read: a person who dismissed the old offer is still due', () => {
    expect(next({ somethingElse: { timesShown: 3 } }, T0)).toBe('start');
  });

  it('P13: review needs room in the person’s AI reads; without it review is not due (home after its wait)', () => {
    const stored = answer(null, 'later', 'start', T0);
    expect(next(stored, at(5), { askable: true, reviewRoom: false })).toBeNull();
    expect(next(stored, at(33), { askable: true, reviewRoom: false })).toBe('home');
  });

  it('start is not first in a window (an old client’s offer started it at review): start waits 14 days', () => {
    const stored = answer(null, 'later', 'review', T0);
    expect(next(stored, at(13.9))).toBeNull();
    expect(next(stored, at(14))).toBe('start');
  });

  it('reads anything malformed as never asked', () => {
    expect(next({ receiptAi: 'nope' }, T0)).toBe('start');
    expect(next({ receiptAi: { timesShown: -1, used: ['bogus'], lastShownAt: 'x' } }, T0)).toBe('start');
  });

  it('nextReceiptAiAsk takes a resolved state', () => {
    expect(nextReceiptAiAsk({ timesShown: 0, windowStartedAt: null, lastShownAt: null, used: [], offAt: null }, OPEN, T0)).toBe('start');
  });
});

describe('the three moments on one counter', () => {
  it('maps each approach to its moment and back', () => {
    for (const approach of ['start', 'review', 'home'] as const) expect(approachOfMoment(momentOfApproach(approach))).toBe(approach);
    expect(approachOfMoment('ask.rhythm')).toBeNull();
  });
});
