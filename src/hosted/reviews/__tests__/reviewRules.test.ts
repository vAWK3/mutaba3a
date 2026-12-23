import { describe, expect, it } from 'vitest';
import { bylinePreview, canSendAnswer, groupOpen, loadDraft, nextOpenId, saveDraft, textIn } from '../reviewRules';
import type { ReviewSummary } from '../reviewsApi';

/** MUT-2270 (epic MUT-2250): the reviewer page's pure rules. */
const s = (id: string, status: ReviewSummary['status'], kind: ReviewSummary['kind'], at: string): ReviewSummary => ({ id, kind, contentKind: kind === 'content' ? 'help_page' : null, title: { en: id }, status, versionN: 1, waitingSince: at });

describe('review rules', () => {
  const items = [s('q1', 'open', 'question', '2026-12-20'), s('c1', 'open', 'content', '2026-12-22'), s('m1', 'to_confirm', 'question', '2026-12-19'), s('q2', 'open', 'question', '2026-12-21')];

  it('groups To confirm, To answer, To approve, newest first in each', () => {
    expect(groupOpen(items).map((g) => [g.group, g.items.map((i) => i.id)])).toEqual([
      ['confirm', ['m1']],
      ['answer', ['q2', 'q1']],
      ['approve', ['c1']],
    ]);
  });

  it('moves to the next item in the list, then wraps, then none', () => {
    expect(nextOpenId(items, 'm1')).toBe('q2');
    expect(nextOpenId(items, 'c1')).toBe('m1');
    expect(nextOpenId([items[0]!], 'q1')).toBeNull();
  });

  it('can send once there is a pick, or text where text is asked', () => {
    expect(canSendAnswer({ hasOptions: true, optionKey: null, other: false, text: '' })).toBe(false);
    expect(canSendAnswer({ hasOptions: true, optionKey: 'a', other: false, text: '' })).toBe(true);
    expect(canSendAnswer({ hasOptions: true, optionKey: null, other: true, text: ' ' })).toBe(false);
    expect(canSendAnswer({ hasOptions: false, optionKey: null, other: false, text: 'x' })).toBe(true);
  });

  it('reads the reader language, else Hebrew first', () => {
    expect(textIn({ he: 'א', en: 'a' }, 'ar')).toBe('א');
    expect(textIn({ en: 'a' }, 'he')).toBe('a');
  });

  it('writes the byline with the title after the name', () => {
    expect(bylinePreview('Reviewed by {name}, {date}', 'Samer', 'CPA', '22 Dec 2026', ', ')).toBe('Reviewed by Samer, CPA, 22 Dec 2026');
    expect(bylinePreview('Reviewed by {name}, {date}', 'Samer', ' ', '22 Dec 2026', ', ')).toBe('Reviewed by Samer, 22 Dec 2026');
  });

  it('keeps a draft per item and drops an empty one', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    saveDraft('q1', { optionKey: 'a', other: false, text: '' }, storage);
    expect(loadDraft('q1', storage)).toEqual({ optionKey: 'a', other: false, text: '' });
    saveDraft('q1', { optionKey: null, other: false, text: ' ' }, storage);
    expect(loadDraft('q1', storage)).toBeNull();
  });
});
