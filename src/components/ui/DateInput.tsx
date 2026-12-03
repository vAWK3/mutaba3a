import { forwardRef, useState, type ChangeEvent, type InputHTMLAttributes, type MouseEvent } from 'react';
import { formatDay, isCalendarDate } from '../../lib/dates';
import { CalendarIcon } from '../icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import './DateInput.css';

/** `dir` is left out on purpose: the shown date follows the page's direction like any other text. */
export type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'dir'>;

/** Opens the browser's own calendar where it can; a browser without `showPicker` keeps its native behaviour. */
function openPicker(input: HTMLInputElement): void {
  if (input.disabled || input.readOnly) return;
  try {
    input.showPicker?.();
  } catch {
    // Not allowed here (no user gesture, cross-origin frame): the native control still works.
  }
}

/**
 * The portal's one date field. A native `<input type="date">` writes its text in the browser's own
 * language ("2026 Nov 24" in an Arabic page), whatever the page says. This keeps the native control
 * (value `YYYY-MM-DD`, calendar, keyboard, form libraries, labels) and hides its text behind a face
 * that shows the same day through `formatDay` in the person's language. The browser also places its
 * own calendar icon by its own language (Chrome ignores CSS `direction` there), so that icon is
 * stretched invisibly over the whole field and ours sits at the field's inline end.
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { value, defaultValue, onChange, onClick, className = 'input', ...rest },
  ref
) {
  const { language } = useLanguage();
  const controlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => String(defaultValue ?? ''));
  const current = controlled ? String(value ?? '') : uncontrolledValue;
  const face = isCalendarDate(current) ? formatDay(current, language) : '';

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!controlled) setUncontrolledValue(event.target.value);
    onChange?.(event);
  };
  const handleClick = (event: MouseEvent<HTMLInputElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented) openPicker(event.currentTarget);
  };

  return (
    <span className="date-input">
      {/* eslint-disable-next-line no-restricted-syntax -- the one native date input; everything else uses this component. */}
      <input type="date"
        ref={ref}
        className={`${className} date-input-native`}
        {...(controlled ? { value } : { defaultValue })}
        onChange={handleChange}
        onClick={handleClick}
        {...rest}
      />
      <span className="date-input-face" aria-hidden="true" data-testid="date-input-face">
        {face}
      </span>
      <CalendarIcon size={16} className="date-input-icon" />
    </span>
  );
});
