import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDraft, readDraft, saveDraft, SUPPORT_DRAFT_KEY } from '../draft';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the Ask draft (MUT-1384 AC6): this device, until sent', () => {
  it('keeps the topic and the text', () => {
    saveDraft({ category: 'money', body: 'The total is off' });
    expect(readDraft()).toEqual({ category: 'money', body: 'The total is off' });
    clearDraft();
    expect(readDraft()).toBeNull();
  });

  it('forgets an empty draft', () => {
    saveDraft({ category: null, body: '   ' });
    expect(localStorage.getItem(SUPPORT_DRAFT_KEY)).toBeNull();
  });

  it('reads nothing from a broken or foreign record', () => {
    localStorage.setItem(SUPPORT_DRAFT_KEY, '{not json');
    expect(readDraft()).toBeNull();
    localStorage.setItem(SUPPORT_DRAFT_KEY, JSON.stringify({ category: 'nope', body: 3 }));
    expect(readDraft()).toBeNull();
  });

  it('never throws when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readDraft()).toBeNull();
    expect(() => saveDraft({ category: 'money', body: 'x' })).not.toThrow();
    expect(() => clearDraft()).not.toThrow();
  });
});
