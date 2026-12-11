import { describe, it, expect, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { formatDay } from '../../../lib/dates';
import { DateInput } from '../DateInput';
import { Input } from '../Input';

const noop = () => {};
const inLanguage = (language: Language) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nProvider translations={{}} language={language} setLanguage={noop}>
        {children}
      </I18nProvider>
    );
  };

const face = () => screen.getByTestId('date-input-face');
const strip = (text: string | null) => (text ?? '').replace(/[‎‏]/g, '');

describe('DateInput', () => {
  it('shows the day in Arabic as dd/mm/yyyy, never the browser’s "2026 Nov 24"', () => {
    render(<DateInput aria-label="Date" value="2026-11-24" onChange={noop} />, { wrapper: inLanguage('ar') });
    expect(strip(face().textContent)).toBe('24/11/2026');
    expect(face().textContent).toBe(formatDay('2026-11-24', 'ar'));
  });

  it('shows the day through formatDay in Hebrew and English', () => {
    const { unmount } = render(<DateInput aria-label="Date" value="2026-11-24" onChange={noop} />, { wrapper: inLanguage('he') });
    expect(face().textContent).toBe(formatDay('2026-11-24', 'he'));
    unmount();
    render(<DateInput aria-label="Date" value="2026-11-24" onChange={noop} />, { wrapper: inLanguage('en') });
    expect(face().textContent).toBe('Nov 24, 2026');
  });

  it('keeps the YYYY-MM-DD value in a field of its own (no native date control), hiding the face from assistive tech', () => {
    render(<DateInput aria-label="Date" value="2026-11-24" onChange={noop} />, { wrapper: inLanguage('ar') });
    const input = screen.getByLabelText('Date') as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input.value).toBe('2026-11-24');
    expect(input).toHaveClass('input', 'date-input-native');
    expect(face()).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows nothing for an empty day', () => {
    render(<DateInput aria-label="Date" value="" onChange={noop} />, { wrapper: inLanguage('ar') });
    expect(face().textContent).toBe('');
  });

  it('follows a controlled value as it changes', () => {
    function Controlled() {
      const [value, setValue] = useState('2026-01-05');
      return <DateInput aria-label="Date" value={value} onChange={(e) => setValue(e.target.value)} />;
    }
    render(<Controlled />, { wrapper: inLanguage('en') });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-03-09' } });
    expect(face().textContent).toBe('Mar 9, 2026');
  });

  it('follows an uncontrolled value from its default and from typing', () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Date" defaultValue="2026-01-05" onChange={onChange} />, { wrapper: inLanguage('en') });
    expect(face().textContent).toBe('Jan 5, 2026');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-02-01' } });
    expect(face().textContent).toBe('Feb 1, 2026');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('opens our calendar on click, and not when disabled', () => {
    render(
      <>
        <DateInput aria-label="Open" value="2026-01-05" onChange={noop} />
        <DateInput aria-label="Closed" value="2026-01-05" onChange={noop} disabled />
      </>,
      { wrapper: inLanguage('en') },
    );
    fireEvent.click(screen.getByLabelText('Closed'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByLabelText('Open'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('hands onChange the new value and the field\'s name, as a native change event would (react-hook-form reads target.value)', () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Date" name="due" defaultValue="" onChange={onChange} />, { wrapper: inLanguage('en') });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-04-09' } });
    const target = onChange.mock.calls[0][0].target as HTMLInputElement;
    expect(target).toBeInstanceOf(HTMLInputElement);
    expect(target.value).toBe('2026-04-09');
    expect(target.name).toBe('due');
  });

  it('forwards its ref to the value input (YYYY-MM-DD), not the text', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<DateInput ref={ref} aria-label="Date" value="2026-01-05" onChange={noop} />, { wrapper: inLanguage('en') });
    expect(ref.current).toBe(screen.getByTestId('date-input-value'));
    expect(ref.current!.value).toBe('2026-01-05');
  });
});

describe('Input type="date"', () => {
  it('renders a DateInput behind its label, error and hint', () => {
    render(<Input type="date" label="Due" id="due" value="2026-11-24" onChange={noop} error="Required" />, { wrapper: inLanguage('ar') });
    const input = screen.getByLabelText('Due') as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input).toHaveClass('input-error', 'date-input-native');
    expect(input.getAttribute('aria-describedby')).toContain('due-error');
    expect(strip(face().textContent)).toBe('24/11/2026');
  });

  it('leaves other types as plain inputs', () => {
    render(<Input type="email" label="Email" />);
    expect(screen.queryByTestId('date-input-face')).toBeNull();
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
  });
});
