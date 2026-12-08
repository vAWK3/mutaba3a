import { beforeEach, describe, expect, it } from 'vitest';
import { answerLocalEmptyGuide, LOCAL_EMPTY_GUIDE_KEY, readLocalEmptyGuide } from '../localEmptyGuide';

/** MUT-1432: Hide on a signed-out device, kept in the server's own prompt shape. */
beforeEach(() => localStorage.clear());

describe('localEmptyGuide', () => {
  it('reads nothing hidden on a fresh device', () => {
    expect(readLocalEmptyGuide()).toEqual({ prompts: {} });
  });

  it('stop hides a page for good and undo brings it back', () => {
    answerLocalEmptyGuide('emptyGuide.expenses', 'stop');
    expect(readLocalEmptyGuide().prompts['emptyGuide.expenses']).toMatchObject({ lastAnswer: 'stop', due: false });
    expect(readLocalEmptyGuide().prompts['emptyGuide.expenses']?.stoppedAt).not.toBeNull();
    answerLocalEmptyGuide('emptyGuide.expenses', 'undo');
    expect(readLocalEmptyGuide()).toEqual({ prompts: {} });
  });

  it('reads malformed storage as nothing hidden', () => {
    localStorage.setItem(LOCAL_EMPTY_GUIDE_KEY, '[1');
    expect(readLocalEmptyGuide()).toEqual({ prompts: {} });
    localStorage.setItem(LOCAL_EMPTY_GUIDE_KEY, '[]');
    expect(readLocalEmptyGuide()).toEqual({ prompts: {} });
  });
});
