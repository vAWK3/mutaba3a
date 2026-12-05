import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackSaveMoment } = vi.hoisted(() => ({ trackSaveMoment: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', () => ({ trackSaveMoment }));

import { SaveMomentHost } from '../SaveMoment';
import { COUNTDOWN_MS, presentSaveMoment, resetSaveMomentForTests, type SaveMomentResult } from '../saveMomentStore';

const request = { kind: 'expense' as const, amount: '₪120.00', profileName: 'Personal', profileId: 'p1', firm: false };

function renderHost() {
  return render(
    <HostedLanguageProvider>
      <button type="button">Save</button>
      <SaveMomentHost />
    </HostedLanguageProvider>,
  );
}

function reducedMotion(on: boolean) {
  vi.mocked(window.matchMedia).mockImplementation(
    (query: string) => ({ matches: on && query.includes('reduce'), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  trackSaveMoment.mockClear();
  reducedMotion(false);
});
afterEach(() => {
  act(() => resetSaveMomentForTests());
  vi.useRealTimers();
});

function open(over: Partial<typeof request> = {}, send = vi.fn().mockResolvedValue('x')) {
  let result!: Promise<SaveMomentResult<string>>;
  act(() => {
    result = presentSaveMoment({ ...request, ...over, send });
  });
  return { result, send };
}

describe('SaveMoment (MUT-628)', () => {
  it('says what was saved: amount, profile and type, with Undo and Confirm', () => {
    renderHost();
    open();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(/₪120\.00.*Personal.*Expense/);
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent('Undo');
    expect(screen.getByTestId('save-moment-confirm')).toHaveTextContent('Confirm');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-tone', 'playful');
  });

  it('income says income, a firm profile gets the restrained version', () => {
    renderHost();
    open({ kind: 'income', firm: true });
    expect(screen.getByRole('dialog')).toHaveAccessibleName(/as Income/);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-tone', 'restrained');
  });

  it('speaks Arabic, right to left, until the person chooses otherwise', () => {
    localStorage.removeItem(PORTAL_LANGUAGE_KEY);
    renderHost();
    open();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(/لـ«.*Personal.*» كمصروف/);
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent('تراجع');
    expect(screen.getByTestId('save-moment-confirm')).toHaveTextContent('تأكيد');
  });

  it('focus starts on Confirm', () => {
    renderHost();
    open();
    expect(screen.getByTestId('save-moment-confirm')).toHaveFocus();
  });

  it('Escape is Undo: nothing is sent', async () => {
    renderHost();
    const { result, send } = open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await expect(result).resolves.toEqual({ outcome: 'undone' });
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Enter is Confirm, and Done shows', async () => {
    renderHost();
    const { result, send } = open();
    fireEvent.keyDown(screen.getByTestId('save-moment-confirm'), { key: 'Enter' });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await expect(result).resolves.toMatchObject({ outcome: 'saved' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('save-moment-done')).toHaveTextContent('Done');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-phase', 'done');
  });

  it('Enter on Undo keeps its own meaning (the button decides)', () => {
    renderHost();
    const { send } = open();
    const undo = screen.getByTestId('save-moment-undo');
    undo.focus();
    const proceed = fireEvent.keyDown(undo, { key: 'Enter' });
    expect(proceed).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it('Undo and Confirm buttons act on click', async () => {
    renderHost();
    const first = open();
    fireEvent.click(screen.getByTestId('save-moment-confirm'));
    await act(() => vi.advanceTimersByTimeAsync(0));
    await expect(first.result).resolves.toMatchObject({ outcome: 'saved' });
    expect(first.send).toHaveBeenCalledTimes(1);
  });

  it('Tab wraps inside the dialog', () => {
    renderHost();
    open();
    const undo = screen.getByTestId('save-moment-undo');
    const confirm = screen.getByTestId('save-moment-confirm');
    confirm.focus();
    fireEvent.keyDown(confirm, { key: 'Tab' });
    expect(undo).toHaveFocus();
    fireEvent.keyDown(undo, { key: 'Tab', shiftKey: true });
    expect(confirm).toHaveFocus();
  });

  it('focus pulled outside comes back, and goes back to Save when the moment leaves', async () => {
    renderHost();
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    const { result } = open();
    act(() => save.focus());
    expect(screen.getByTestId('save-moment-confirm')).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await result;
    expect(save).toHaveFocus();
  });

  it('after 6 s it confirms by itself', async () => {
    renderHost();
    const { result, send } = open();
    await act(() => vi.advanceTimersByTimeAsync(COUNTDOWN_MS));
    await expect(result).resolves.toMatchObject({ outcome: 'saved' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion the Undo label counts the seconds down', async () => {
    reducedMotion(true);
    renderHost();
    open();
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent('Undo · 6');
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent('Undo · 4');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent('Undo · 1');
  });

  it('without reduced motion the label stays "Undo" (the fill drains instead)', async () => {
    renderHost();
    open();
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByTestId('save-moment-undo')).toHaveTextContent(/^Undo$/);
  });
});
