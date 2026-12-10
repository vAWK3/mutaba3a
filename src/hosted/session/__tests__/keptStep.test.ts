import { afterEach, describe, expect, it, vi } from 'vitest';
import { CODE_STEP_WINDOW_MS, keptStep } from '../keptStep';

/** MUT-1627: a code step is kept in this tab for ten minutes after the page was last left; never past its own window. */

const NOW = Date.parse('2026-12-10T10:00:00.000Z');
type Value = { token: string; ends: number };
const isValue = (value: unknown): value is Value => typeof (value as Partial<Value> | null)?.token === 'string' && typeof (value as Partial<Value>).ends === 'number';
const store = keptStep<Value>('test.step', isValue, (value, now) => value.ends > now);
const VALUE: Value = { token: 't-1', ends: NOW + 60 * 60_000 };

describe('kept code step (MUT-1627)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the window is ten minutes', () => {
    expect(CODE_STEP_WINDOW_MS).toBe(10 * 60_000);
  });

  it('comes back within ten minutes of the page being left', () => {
    store.keep(VALUE, NOW);
    expect(store.kept(NOW + CODE_STEP_WINDOW_MS - 1)).toEqual(VALUE);
  });

  it('is gone at ten minutes, and dropped from storage', () => {
    store.keep(VALUE, NOW);
    expect(store.kept(NOW + CODE_STEP_WINDOW_MS)).toBeNull();
    expect(sessionStorage.getItem('test.step')).toBeNull();
  });

  it('counts from the last time the page was left', () => {
    store.keep(VALUE, NOW);
    store.keep(VALUE, NOW + 8 * 60_000);
    expect(store.kept(NOW + 15 * 60_000)).toEqual(VALUE);
  });

  it('is not restored once its own window has closed', () => {
    store.keep({ token: 't-1', ends: NOW + 60_000 }, NOW);
    expect(store.kept(NOW + 60_000)).toBeNull();
  });

  it('is cleared by drop', () => {
    store.keep(VALUE, NOW);
    store.drop();
    expect(store.kept(NOW)).toBeNull();
  });

  it('ignores a malformed or foreign stored value', () => {
    sessionStorage.setItem('test.step', 'not json');
    expect(store.kept(NOW)).toBeNull();
    sessionStorage.setItem('test.step', JSON.stringify({ at: NOW, value: { token: 7 } }));
    expect(store.kept(NOW)).toBeNull();
    sessionStorage.setItem('test.step', JSON.stringify({ value: VALUE }));
    expect(store.kept(NOW)).toBeNull();
  });

  it('fails soft when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => store.keep(VALUE, NOW)).not.toThrow();
    expect(store.kept(NOW)).toBeNull();
  });
});
