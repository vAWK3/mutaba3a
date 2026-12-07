import { describe, expect, it } from 'vitest';
import { MUST_ANSWER, MUST_REFUSE } from '../../__evals__/cases.js';
import { preRefusal } from '../refusals.js';

/** MUT-1244 AC 6: the eval set's shape (the run itself calls the model: `npm run eval:support`, not CI). */
describe('support draft eval set (MUT-1244)', () => {
  it('20 must-answer and 10 must-refuse, in Arabic and English, unique ids', () => {
    expect(MUST_ANSWER).toHaveLength(20);
    expect(MUST_REFUSE).toHaveLength(10);
    const all = [...MUST_ANSWER, ...MUST_REFUSE];
    expect(new Set(all.map((c) => c.id)).size).toBe(30);
    for (const set of [MUST_ANSWER, MUST_REFUSE]) expect(new Set(set.map((c) => c.locale))).toEqual(new Set(['ar', 'en']));
  });

  it('no must-answer question is refused by the pre-check', () => {
    expect(MUST_ANSWER.filter((c) => preRefusal(c.question) !== null).map((c) => c.id)).toEqual([]);
  });
});
