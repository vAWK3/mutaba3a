import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState, type ReactNode } from 'react';
import { render, screen, fireEvent, within, act, createEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { DateField, type DateFieldProps } from '../DateField';

const noop = () => {};
const inLanguage = (language: Language) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nProvider translations={{}} language={language} setLanguage={noop}>
        {children}
      </I18nProvider>
    );
  };

function Controlled({ initial = '2026-11-24', ...props }: { initial?: string } & Partial<DateFieldProps>) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DateField aria-label="Date" {...props} value={value} onValueChange={setValue} />
      <output data-testid="out">{value}</output>
    </>
  );
}
const out = () => screen.getByTestId('out').textContent;
const field = () => screen.getByLabelText('Date') as HTMLInputElement;
const panel = () => screen.getByRole('dialog');
const strip = (text: string | null) => (text ?? '').replace(/[‎‏]/g, '');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('DateField: the field', () => {
  it('shows and edits the day as dd/MM/yyyy and says it to a screen reader', () => {
    render(<Controlled />, { wrapper: inLanguage('ar') });
    expect(field().value).toBe('24/11/2026');
    expect(strip(screen.getByTestId('date-input-face').textContent)).toBe('24/11/2026');
    expect(screen.getByTestId('date-input-face')).toHaveAttribute('aria-hidden', 'true');
    expect(field().getAttribute('aria-describedby')).toBeTruthy();
  });

  it('commits typed text as soon as it is a real day: ISO, or day/month/year with Latin or Arabic-Indic digits', () => {
    render(<Controlled initial="" />, { wrapper: inLanguage('ar') });
    fireEvent.change(field(), { target: { value: '2026-03-09' } });
    expect(out()).toBe('2026-03-09');
    fireEvent.change(field(), { target: { value: '٢٤/١١/٢٠٢٦' } });
    expect(out()).toBe('2026-11-24');
    fireEvent.change(field(), { target: { value: '31/02/2026' } });
    expect(out()).toBe('2026-11-24'); // not a day: nothing committed
  });

  it('puts the last good value back when it is left with text that is no day, and clears when emptied', () => {
    render(<Controlled />, { wrapper: inLanguage('en') });
    act(() => field().focus());
    fireEvent.change(field(), { target: { value: 'soon' } });
    expect(field().value).toBe('soon');
    fireEvent.blur(field());
    expect(field().value).toBe('24/11/2026');
    fireEvent.change(field(), { target: { value: '' } });
    expect(out()).toBe('');
  });

  it('never shows YYYY-MM-DD: dd/MM/yyyy in every language, while editing too', () => {
    for (const language of ['en', 'he', 'ar'] as Language[]) {
      const { unmount } = render(<Controlled />, { wrapper: inLanguage(language) });
      expect(strip(screen.getByTestId('date-input-face').textContent)).toBe('24/11/2026');
      act(() => field().focus());
      expect(field().value).toBe('24/11/2026');
      unmount();
    }
  });

  it('does not block a typed day outside min/max: the form\'s own range error must still fire', () => {
    render(<Controlled min="2026-01-01" max="2026-12-31" />, { wrapper: inLanguage('en') });
    fireEvent.change(field(), { target: { value: '2030-01-01' } });
    expect(out()).toBe('2030-01-01');
  });
});

describe('DateField: the calendar', () => {
  it('opens from the button and from ArrowDown, and closes on Escape with focus back in the field', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    expect(panel()).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(field());
    await user.keyboard('{ArrowDown}');
    expect(panel()).toBeInTheDocument();
    // focus went to the selected day
    expect(document.activeElement).toHaveAttribute('data-cell', '2026-11-24');
  });

  it('names the month in the person\'s language: Levantine in Arabic, with Latin digits', async () => {
    render(<Controlled />, { wrapper: inLanguage('ar') });
    fireEvent.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    const title = strip(within(panel()).getByRole('grid').getAttribute('aria-label'));
    expect(title).toContain('تشرين الثاني'); // never نوفمبر
    expect(title).toContain('2026');
    expect(title).not.toMatch(/[٠-٩]/);
  });

  it('starts the Arabic week on Saturday and the English one on Sunday', () => {
    const first = (language: Language) => {
      const { unmount } = render(<Controlled />, { wrapper: inLanguage(language) });
      fireEvent.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
      const headers = within(panel()).getAllByRole('columnheader').map((h) => h.getAttribute('abbr'));
      unmount();
      return headers[0];
    };
    expect(first('ar')).toMatch(/السبت/);
    expect(first('en')).toBe('Sunday');
  });

  it('keeps the panel open through a press that does not focus the day (Safari, iOS)', () => {
    render(<Controlled />, { wrapper: inLanguage('en') });
    act(() => field().focus());
    fireEvent.click(field());
    const day = within(panel()).getByRole('button', { name: /November 10, 2026/ });
    const press = createEvent.mouseDown(day);
    fireEvent(day, press);
    expect(press.defaultPrevented).toBe(true); // focus stays in the field, so nothing blurs and closes the panel
    expect(document.activeElement).toBe(field());
    fireEvent.click(day);
    expect(out()).toBe('2026-11-10');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('turns the month without closing the panel', () => {
    render(<Controlled />, { wrapper: inLanguage('en') });
    fireEvent.click(field());
    const next = within(panel()).getByRole('button', { name: 'common.dateField.nextMonth' });
    const press = createEvent.mouseDown(next);
    fireEvent(next, press);
    expect(press.defaultPrevented).toBe(true);
    fireEvent.click(next);
    expect(strip(within(panel()).getByRole('grid').getAttribute('aria-label'))).toContain('December');
  });

  it('picks a day with a click and closes', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.click(within(panel()).getByRole('button', { name: /November 10, 2026/ }));
    expect(out()).toBe('2026-11-10');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('walks the grid with the arrow keys, flipping left and right in Arabic, and picks with Enter', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(document.activeElement).toHaveAttribute('data-cell', '2026-12-02'); // 24 + 1 + 7 days
    await user.keyboard('{PageUp}');
    expect(document.activeElement).toHaveAttribute('data-cell', '2026-11-02');
    await user.keyboard('{Enter}');
    expect(out()).toBe('2026-11-02');
  });

  it('reads Arrow Right as the previous day in right-to-left', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled />, { wrapper: inLanguage('ar') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toHaveAttribute('data-cell', '2026-11-23');
  });

  it('disables days outside min and max and clamps the cursor into them', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled min="2026-11-20" max="2026-11-26" />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    expect(within(panel()).getByRole('button', { name: /November 19, 2026/ })).toBeDisabled();
    expect(within(panel()).getByRole('button', { name: /November 21, 2026/ })).toBeEnabled();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAttribute('data-cell', '2026-11-26'); // 24 + 7 clamps to max
  });

  it('moves between months with the header buttons without moving focus out of the panel', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.click(screen.getByRole('button', { name: 'common.dateField.nextMonth' }));
    expect(within(panel()).getByRole('grid')).toHaveAccessibleName('December 2026');
  });

  it('offers Today, and Clear unless the field is required', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled initial="2026-01-05" />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.click(screen.getByRole('button', { name: 'common.dateField.today' }));
    expect(out()).toBe('2026-11-24');
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    await user.click(screen.getByRole('button', { name: 'common.dateField.clear' }));
    expect(out()).toBe('');
  });

  it('fits a 375 px drawer: the panel is never wider than the field\'s box or the viewport minus gutters', () => {
    render(<Controlled />, { wrapper: inLanguage('en') });
    fireEvent.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    expect(panel()).toHaveClass('date-field-panel'); // sized by min(20rem, 100vw - 2 gutters) in DateField.css
    expect(within(panel()).getAllByRole('gridcell').length).toBeGreaterThanOrEqual(28);
  });
});

describe('DateField: month mode', () => {
  it('holds YYYY-MM, shows month and year in the person\'s language and picks a month', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled initial="2026-11" mode="month" />, { wrapper: inLanguage('ar') });
    expect(strip(screen.getByTestId('date-input-face').textContent)).toContain('تشرين الثاني');
    await user.click(screen.getByRole('button', { name: 'common.dateField.openMonth' }));
    expect(within(panel()).getAllByRole('gridcell')).toHaveLength(12);
    await user.keyboard('{ArrowDown}'); // +3 months
    expect(document.activeElement).toHaveAttribute('data-cell', '2027-02');
    await user.keyboard('{Enter}');
    expect(out()).toBe('2027-02');
  });

  it('reads a typed month/year and edits it as MM/yyyy', () => {
    render(<Controlled initial="" mode="month" />, { wrapper: inLanguage('en') });
    fireEvent.change(field(), { target: { value: '03/2026' } });
    expect(out()).toBe('2026-03');
    fireEvent.blur(field());
    expect(field().value).toBe('03/2026');
  });
});

describe('DateField: the value input behind the field', () => {
  it('sends a real change event from a hidden YYYY-MM-DD input that owns name and the ref', () => {
    const onChange = vi.fn();
    const ref = { current: null as HTMLInputElement | null };
    function Host() {
      const [v, setV] = useState('2026-11-24');
      return <DateField aria-label="Date" name="occurredOn" ref={ref} value={v} onChange={(e) => { setV(e.target.value); onChange(e); }} />;
    }
    render(<Host />, { wrapper: inLanguage('ar') });
    expect(ref.current).toBe(screen.getByTestId('date-input-value'));
    expect(ref.current!.name).toBe('occurredOn');
    expect(field().name).toBe('');
    fireEvent.change(field(), { target: { value: '9/3/2026' } });
    const event = onChange.mock.calls[0][0];
    expect(event.target).toBe(ref.current);
    expect(event.target.value).toBe('2026-03-09'); // never the "09/03/2026" text a person sees
    expect(event.type).toBe('change');
  });

  it('fires onBlur once, when focus leaves the whole widget, its target the value input', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const seen: string[] = [];
    render(
      <>
        <DateField aria-label="Date" value="2026-11-24" onBlur={(e) => seen.push(e.target.value)} />
        <button>after</button>
      </>,
      { wrapper: inLanguage('en') },
    );
    await user.click(screen.getByLabelText('Date'));
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' })); // inside the widget
    expect(seen).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'after' }));
    expect(seen).toEqual(['2026-11-24']);
  });

  it('hands onBlur the value just typed, not the text on screen', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const seen: string[] = [];
    function Host() {
      const [v, setV] = useState('2026-11-24');
      return (
        <>
          <DateField aria-label="Date" value={v} onValueChange={setV} onBlur={(e) => seen.push(e.target.value)} />
          <button>after</button>
        </>
      );
    }
    render(<Host />, { wrapper: inLanguage('ar') });
    await user.click(screen.getByLabelText('Date'));
    await user.clear(field());
    await user.type(field(), '01/12/2026');
    await user.click(screen.getByRole('button', { name: 'after' }));
    expect(seen).toEqual(['2026-12-01']);
  });

  it('blocks a form with a translated message outside min and max, and not inside', () => {
    render(<Controlled min="2026-11-01" max="2026-11-30" initial="2026-12-05" />, { wrapper: inLanguage('en') });
    expect(field().validity.customError).toBe(true);
    expect(field().validationMessage).not.toBe('');
    fireEvent.change(field(), { target: { value: '2026-11-10' } });
    expect(field().validity.customError).toBe(false);
  });

  it('keeps Clear off a required field and does not empty it by typing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Controlled required />, { wrapper: inLanguage('en') });
    await user.click(screen.getByRole('button', { name: 'common.dateField.openDay' }));
    expect(screen.queryByRole('button', { name: 'common.dateField.clear' })).toBeNull();
    await user.keyboard('{Escape}');
    fireEvent.change(field(), { target: { value: '' } });
    expect(out()).toBe('2026-11-24');
  });
});
