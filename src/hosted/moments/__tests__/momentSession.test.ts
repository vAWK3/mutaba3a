import { afterEach, describe, expect, it, vi } from 'vitest';
import { TAB_MOMENT_KEY, clearTabMoment, markTabMomentUsed, tabMomentUsed } from '../momentSession';

/** MUT-1226 (AC1): one interrupting moment per tab session, remembered in sessionStorage, harmless when storage is not. */
afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('the tab session memory', () => {
  it('is clean in a new tab, used once a moment was shown, clean again after sign-out', () => {
    expect(tabMomentUsed()).toBe(false);
    markTabMomentUsed('tip.scan');
    expect(tabMomentUsed()).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(TAB_MOMENT_KEY)!)).toMatchObject({ id: 'tip.scan' });
    clearTabMoment();
    expect(tabMomentUsed()).toBe(false);
  });

  it('treats storage that throws as not used, and never throws itself', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(tabMomentUsed()).toBe(false);
    expect(() => markTabMomentUsed('tip.scan')).not.toThrow();
    expect(() => clearTabMoment()).not.toThrow();
  });
});
