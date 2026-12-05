import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { trackSaveMoment } = vi.hoisted(() => ({ trackSaveMoment: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', () => ({ trackSaveMoment }));

import { registerAfterSave } from '../afterSaveSlot';
import { COUNTDOWN_MS, DONE_BEAT_MS, LEAVE_MS, UNDO_MS, presentSaveMoment, resetSaveMomentForTests, useSaveMoment } from '../saveMomentStore';

const base = { kind: 'expense' as const, amount: '₪120.00', profileName: 'Personal', profileId: 'p1', firm: false };

beforeEach(() => {
  vi.useFakeTimers();
  trackSaveMoment.mockClear();
});
afterEach(() => {
  resetSaveMomentForTests();
  vi.useRealTimers();
});

describe('presentSaveMoment (MUT-628)', () => {
  it('holds the request for the whole countdown, then sends it and counts auto_confirmed', async () => {
    const send = vi.fn().mockResolvedValue({ id: 'e1' });
    const result = presentSaveMoment({ ...base, send });
    expect(useSaveMoment.getState().active?.phase).toBe('countdown');
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledWith({ keepalive: false });
    await expect(result).resolves.toEqual({ outcome: 'saved', value: { id: 'e1' } });
    expect(trackSaveMoment).toHaveBeenCalledWith('expense', 'auto_confirmed');
  });

  it('Confirm sends at once and counts confirmed', async () => {
    const send = vi.fn().mockResolvedValue('x');
    const result = presentSaveMoment({ ...base, send });
    useSaveMoment.getState().confirm();
    expect(send).toHaveBeenCalledTimes(1);
    expect(useSaveMoment.getState().active?.phase).toBe('done');
    await expect(result).resolves.toMatchObject({ outcome: 'saved' });
    expect(trackSaveMoment).toHaveBeenCalledWith('expense', 'confirmed');
    // the countdown timer must not send a second time
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(trackSaveMoment).toHaveBeenCalledTimes(1);
  });

  it('Undo sends nothing, is counted undone, and leaves after 240 ms', async () => {
    const send = vi.fn().mockResolvedValue('x');
    const result = presentSaveMoment({ ...base, send });
    useSaveMoment.getState().undo();
    expect(useSaveMoment.getState().active?.phase).toBe('undo');
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    await expect(result).resolves.toEqual({ outcome: 'undone' });
    expect(useSaveMoment.getState().active).toBeNull();
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2);
    expect(send).not.toHaveBeenCalled();
    expect(trackSaveMoment).toHaveBeenCalledTimes(1);
    expect(trackSaveMoment).toHaveBeenCalledWith('expense', 'undone');
  });

  it('a refused request closes the confirmation, rejects with its error and counts nothing', async () => {
    const send = vi.fn().mockRejectedValue(new Error('CLOSED_MONTH'));
    const result = presentSaveMoment({ ...base, send });
    const assertion = expect(result).rejects.toThrow('CLOSED_MONTH');
    useSaveMoment.getState().confirm();
    await assertion;
    expect(useSaveMoment.getState().active).toBeNull();
    expect(trackSaveMoment).not.toHaveBeenCalled();
  });

  it('closes after Done and its fade, and only then opens the after_save slot', async () => {
    const slot = vi.fn();
    const off = registerAfterSave(slot);
    const result = presentSaveMoment({ ...base, kind: 'income', send: vi.fn().mockResolvedValue('x') });
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS - 10);
    expect(slot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10);
    await result;
    await vi.advanceTimersByTimeAsync(DONE_BEAT_MS + LEAVE_MS - 1);
    expect(slot).not.toHaveBeenCalled();
    expect(useSaveMoment.getState().active).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(useSaveMoment.getState().active).toBeNull();
    expect(slot).toHaveBeenCalledWith({ kind: 'income', profileId: 'p1' });
    off();
  });

  it('never opens the slot after Undo', async () => {
    const slot = vi.fn();
    const off = registerAfterSave(slot);
    void presentSaveMoment({ ...base, send: vi.fn() });
    useSaveMoment.getState().undo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(slot).not.toHaveBeenCalled();
    off();
  });

  it('firm profiles get the restrained tone, everyone else the playful one', () => {
    void presentSaveMoment({ ...base, firm: true, send: vi.fn() });
    expect(useSaveMoment.getState().active?.tone).toBe('restrained');
    resetSaveMomentForTests();
    void presentSaveMoment({ ...base, send: vi.fn() });
    expect(useSaveMoment.getState().active?.tone).toBe('playful');
  });

  it('a tab closing mid-countdown sends by keepalive and counts backgrounded, once', async () => {
    const send = vi.fn().mockResolvedValue('x');
    void presentSaveMoment({ ...base, send });
    window.dispatchEvent(new Event('pagehide'));
    expect(send).toHaveBeenCalledWith({ keepalive: true });
    expect(trackSaveMoment).toHaveBeenCalledWith('expense', 'backgrounded');
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('refuses a second confirmation while one is open', async () => {
    void presentSaveMoment({ ...base, send: vi.fn() });
    await expect(presentSaveMoment({ ...base, send: vi.fn() })).rejects.toThrow();
  });
});
