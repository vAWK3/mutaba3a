import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { addDays, addMonths, addMonthsToMonth, clampDay, endOfWeek, inRange, isRealDay, isRealMonth, monthGrid, parseTypedDay, parseTypedMonth, startOfWeek, typedDay, typedMonth } from '../../lib/dateGrid';
import { isCalendarDate, todayLocalISO } from '../../lib/dates';
import { getLocale, useLanguage } from '../../lib/i18n/core';
import { CalendarIcon, ChevronIcon } from '../icons/generated';
import './DateField.css';

/**
 * The portal's own date field (MUT-588): a text field that takes a typed date and a month-grid popover, both in the
 * person's language. Native date and month inputs draw the browser's calendar in the browser's language; this draws
 * ours: Levantine month names and Latin digits (`getLocale`, MUT-587), the week starting Saturday in Arabic, right to
 * left, arrow-key navigation, and a panel that fits a 375 px drawer.
 *
 * The value contract is the native one: `YYYY-MM-DD` (`YYYY-MM` in month mode), '' for none. Typing commits as soon as
 * the text is a real date (ISO, or day/month/year) and is never blocked by min/max, so a form's own range error still
 * fires; the grid disables what is out of range. A day reads `dd/MM/yyyy` (Latin digits) both while editing and in the
 * face, never `YYYY-MM-DD`; a month is typed `MM/yyyy` and its face names the month (aria-hidden; screen readers get the
 * same words from a described-by).
 *
 * Presses inside the panel and on the calendar button never take focus (mousedown is prevented): Safari and iOS do not
 * focus a pressed button, so the field would blur to nothing and close the panel before the click lands.
 */

export type DateFieldMode = 'day' | 'month';

export interface DateFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'dir' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'> {
  value: string;
  /** The new value, as text. Same moment as `onChange`. */
  onValueChange?: (value: string) => void;
  /**
   * A real change event from the hidden value input (the one `name` and the forwarded ref belong to), so a form
   * library or `event.target.value` reads `YYYY-MM-DD` and never the text a person sees.
   */
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  mode?: DateFieldMode;
  min?: string;
  max?: string;
}

/** Sets the value input as a person would, so React (and any form library) sees a real change event. */
function emitValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Saturday in Arabic, Sunday elsewhere (the week the portal's Arabic readers count). */
const WEEK_START: Record<string, number> = { ar: 6 };
const SUNDAY_ANCHOR = '2026-01-04';

const parse = (mode: DateFieldMode, text: string) => (mode === 'day' ? parseTypedDay(text) : parseTypedMonth(text));
const valid = (mode: DateFieldMode, value: string) => (mode === 'day' ? isRealDay(value) : isRealMonth(value));
const typed = (mode: DateFieldMode, value: string) => (value === '' ? '' : mode === 'day' ? typedDay(value) : typedMonth(value));
const keepFocus = (event: MouseEvent) => event.preventDefault();

export const DateField = forwardRef<HTMLInputElement, DateFieldProps>(function DateField(
  { value, onValueChange, onChange, name, mode = 'day', min, max, className = 'input', onBlur, onFocus, onClick, onKeyDown, disabled, readOnly, required, 'aria-describedby': describedBy, ...rest },
  ref,
) {
  const { language, t, direction } = useLanguage();
  const valueRef = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  const rtl = direction === 'rtl';
  const locale = getLocale(language);
  const weekStart = WEEK_START[language] ?? 0;
  const uid = useId();
  const panelId = `${uid}-panel`;
  const spokenId = `${uid}-spoken`;

  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => valueRef.current as HTMLInputElement);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [cursor, setCursor] = useState('');
  const focusCell = useRef(false);

  const unit = mode === 'day' ? 'day' : 'month';
  const slice = unit === 'day' ? 10 : 7;
  const current = valid(mode, value) ? value : '';
  const today = todayLocalISO().slice(0, slice);
  const bounds = { min: min && valid(mode, min) ? min : undefined, max: max && valid(mode, max) ? max : undefined };
  const withinBounds = (v: string) => inRange(v, bounds.min, bounds.max);
  const clamp = (v: string) => (mode === 'day' ? clampDay(v, bounds.min, bounds.max) : bounds.min && v < bounds.min ? bounds.min : bounds.max && v > bounds.max ? bounds.max : v);

  const dateFormat = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  const monthFace = dateFormat({ month: 'long', year: 'numeric' });
  const at = (v: string) => new Date(`${mode === 'day' ? v : `${v}-01`}T00:00:00Z`);
  const faceOf = (v: string) => (mode === 'day' ? typedDay(v) : monthFace.format(at(v)));
  const face = current ? faceOf(current) : '';
  const spoken = current ? (mode === 'day' ? dateFormat({ dateStyle: 'long' }).format(at(current)) : face) : '';
  // What a person typed shows until it is a date the parent then did not keep (a clamp, a refusal): then the value does.
  const typedAs = draft === null ? null : parse(mode, draft);
  const shown = draft !== null && (typedAs === null || typedAs === current) ? draft : typed(mode, current);

  const commit = (next: string) => {
    if (next === value || !valueRef.current) return;
    latest.current = next;
    emitValue(valueRef.current, next);
  };
  const onValueInput = (event: ChangeEvent<HTMLInputElement>) => {
    onValueChange?.(event.target.value);
    onChange?.(event);
  };

  // The browser's own range check, in the person's language: a form with a day outside min..max does not submit.
  const rangeMessage = () => {
    const from = bounds.min ? faceOf(bounds.min) : '';
    const to = bounds.max ? faceOf(bounds.max) : '';
    if (bounds.min && bounds.max) return t('common.dateField.between', { min: from, max: to });
    return bounds.min ? t('common.dateField.onOrAfter', { min: from }) : t('common.dateField.onOrBefore', { max: to });
  };
  const outOfRange = current !== '' && !inRange(current, bounds.min, bounds.max);
  const validity = outOfRange ? rangeMessage() : '';
  useEffect(() => {
    latest.current = value; // after every draw: a change the parent refused must not outlive it
  });
  useEffect(() => {
    inputRef.current?.setCustomValidity(validity);
  }, [validity]);

  // --- typing -------------------------------------------------------------------------------------------------
  const onText = (text: string) => {
    const focused = document.activeElement === inputRef.current;
    setDraft(focused ? text : null);
    if (text.trim() === '') return required ? undefined : commit('');
    const parsed = parse(mode, text);
    if (parsed) commit(parsed);
  };
  const settleDraft = () => {
    if (draft === null) return;
    const parsed = draft.trim() === '' ? (required ? null : '') : parse(mode, draft);
    if (parsed !== null) commit(parsed);
    setDraft(null);
  };

  // --- the panel ----------------------------------------------------------------------------------------------
  const openPanel = (focusGrid: boolean) => {
    if (disabled || readOnly) return;
    setCursor(clamp(current || today));
    focusCell.current = focusGrid;
    setOpen(true);
  };
  const closePanel = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) inputRef.current?.focus();
  };

  useEffect(() => {
    if (!open || !focusCell.current) return;
    focusCell.current = false;
    panelRef.current?.querySelector<HTMLElement>('[data-cell][tabindex="0"]')?.focus();
  }, [open, cursor]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const pick = (next: string) => {
    commit(next);
    setDraft(null);
    closePanel(true);
  };

  const moveTo = (next: string) => {
    focusCell.current = true;
    setCursor(clamp(next));
  };
  const step = (key: string, shift: boolean): string | null => {
    // The grid is drawn in the page's direction, so "right" is the previous day in right-to-left.
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (mode === 'day') {
      if (key === forward) return addDays(cursor, 1);
      if (key === back) return addDays(cursor, -1);
      if (key === 'ArrowDown') return addDays(cursor, 7);
      if (key === 'ArrowUp') return addDays(cursor, -7);
      if (key === 'Home') return startOfWeek(cursor, weekStart);
      if (key === 'End') return endOfWeek(cursor, weekStart);
      if (key === 'PageDown') return addMonths(cursor, shift ? 12 : 1);
      if (key === 'PageUp') return addMonths(cursor, shift ? -12 : -1);
      return null;
    }
    if (key === forward) return addMonthsToMonth(cursor, 1);
    if (key === back) return addMonthsToMonth(cursor, -1);
    if (key === 'ArrowDown') return addMonthsToMonth(cursor, 3);
    if (key === 'ArrowUp') return addMonthsToMonth(cursor, -3);
    if (key === 'Home') return `${cursor.slice(0, 4)}-01`;
    if (key === 'End') return `${cursor.slice(0, 4)}-12`;
    if (key === 'PageDown') return addMonthsToMonth(cursor, 12);
    if (key === 'PageUp') return addMonthsToMonth(cursor, -12);
    return null;
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
      return;
    }
    if (!(event.target as HTMLElement).closest('[data-cell]')) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (withinBounds(cursor)) pick(cursor);
      return;
    }
    const next = step(event.key, event.shiftKey);
    if (next) {
      event.preventDefault();
      moveTo(next);
    }
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'ArrowDown' || (event.altKey && event.key === 'ArrowUp')) {
      event.preventDefault();
      openPanel(true);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Enter') {
      settleDraft();
    }
  };

  // onBlur fires once, when focus leaves the whole widget (field, button, panel); its target is the value input.
  const onRootBlur = (event: FocusEvent<HTMLSpanElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setOpen(false);
    const target = valueRef.current;
    if (!onBlur || !target) return;
    // A commit just made may not be redrawn yet; the value input must already say what the field now holds.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(target, latest.current);
    onBlur({ ...event, target, currentTarget: target } as unknown as FocusEvent<HTMLInputElement>);
  };
  const onInputBlur = () => settleDraft();

  // A finger on the field opens the panel and leaves the keyboard down; a mouse or a keyboard edits as usual.
  const onInputPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.pointerType !== 'touch' || disabled || readOnly) return;
    event.preventDefault();
    if (open) setOpen(false);
    else openPanel(true);
  };
  const onInputClick = (event: MouseEvent<HTMLInputElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented && !open) openPanel(false);
  };

  // --- what the panel draws -----------------------------------------------------------------------------------
  const month = cursor.slice(0, 7);
  const year = cursor.slice(0, 4);
  const title = mode === 'day' ? (cursor ? dateFormat({ month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00Z`)) : '') : year;
  const grid = open && mode === 'day' && cursor ? monthGrid(month, weekStart) : [];
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(SUNDAY_ANCHOR, weekStart + i);
    return { short: dateFormat({ weekday: 'short' }).format(new Date(`${day}T00:00:00Z`)), long: dateFormat({ weekday: 'long' }).format(new Date(`${day}T00:00:00Z`)) };
  });
  const monthName = dateFormat({ month: 'long' });
  const dayLabel = dateFormat({ dateStyle: 'full' });
  const prevDisabled = mode === 'day' ? Boolean(bounds.min) && addMonths(`${month}-01`, 0) <= `${bounds.min!.slice(0, 7)}-01` : Boolean(bounds.min) && year <= bounds.min!.slice(0, 4);
  const nextDisabled = mode === 'day' ? Boolean(bounds.max) && month >= bounds.max!.slice(0, 7) : Boolean(bounds.max) && year >= bounds.max!.slice(0, 4);
  const shiftView = (n: number) => {
    // A day keeps focus in the grid as the month turns, so the field does not lose it with the old month's cells.
    focusCell.current = Boolean(panelRef.current?.contains(document.activeElement));
    setCursor(clamp(mode === 'day' ? addMonths(cursor, n) : addMonthsToMonth(cursor, n * 12)));
  };
  const label = t(mode === 'day' ? 'common.dateField.openDay' : 'common.dateField.openMonth');

  const cell = (value: string, text: string, spoken: string, muted = false) => {
    const selected = value === current;
    const disabledCell = !withinBounds(value);
    return (
      <button
        type="button"
        key={value}
        data-cell={value}
        tabIndex={value === cursor ? 0 : -1}
        className={['date-field-cell', 'press', selected ? 'is-selected' : '', value === today ? 'is-today' : '', muted ? 'is-muted' : ''].filter(Boolean).join(' ')}
        aria-label={spoken}
        aria-pressed={selected}
        disabled={disabledCell}
        onClick={() => pick(value)}
        onFocus={() => value !== cursor && setCursor(value)}
      >
        {text}
      </button>
    );
  };

  return (
    <span ref={rootRef} className="date-input date-field" onBlur={onRootBlur}>
      <input
        {...rest}
        ref={inputRef}
        required={required}
        type="text"
        aria-haspopup="dialog"
        min={min}
        max={max}
        aria-describedby={[describedBy, face ? spokenId : null].filter(Boolean).join(' ') || undefined}
        autoComplete="off"
        inputMode="numeric"
        dir="ltr"
        disabled={disabled}
        readOnly={readOnly}
        className={`${className} date-input-native`}
        value={shown}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={onInputKeyDown}
        onBlur={onInputBlur}
        onFocus={onFocus}
        onClick={onInputClick}
        onPointerDown={onInputPointerDown}
      />
      <input
        ref={valueRef}
        type="text"
        className="date-input-value"
        name={name}
        value={current}
        onChange={onValueInput}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="date-input-value"
      />
      <span className="date-input-face" aria-hidden="true" data-testid="date-input-face">
        {draft === null && isCalendarOrMonth(mode, current) ? face : ''}
      </span>
      {face && (
        <span id={spokenId} className="sr-only">
          {spoken}
        </span>
      )}
      <button type="button" className="date-input-icon date-field-open press" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled || readOnly} onMouseDown={keepFocus} onClick={() => (open ? closePanel(true) : openPanel(true))}>
        <CalendarIcon size={16} />
      </button>
      {open && (
        <div ref={panelRef} id={panelId} role="dialog" aria-label={label} className="date-field-panel" onKeyDown={onPanelKeyDown} onMouseDown={keepFocus}>
          <div className="date-field-head">
            <button type="button" className="date-field-nav press" aria-label={t(mode === 'day' ? 'common.dateField.prevMonth' : 'common.dateField.prevYear')} disabled={prevDisabled} onClick={() => shiftView(-1)}>
              <ChevronIcon size={16} className="date-field-chevron date-field-chevron-prev" />
            </button>
            <span className="date-field-title" aria-live="polite">
              {title}
            </span>
            <button type="button" className="date-field-nav press" aria-label={t(mode === 'day' ? 'common.dateField.nextMonth' : 'common.dateField.nextYear')} disabled={nextDisabled} onClick={() => shiftView(1)}>
              <ChevronIcon size={16} className="date-field-chevron" />
            </button>
          </div>
          {mode === 'day' ? (
            <table role="grid" aria-label={title} className="date-field-grid">
              <thead>
                <tr>
                  {weekdays.map((day) => (
                    <th key={day.long} scope="col" abbr={day.long}>
                      {day.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((week) => (
                  <tr key={week[0]}>
                    {week.map((day) => (
                      <td key={day} role="gridcell">
                        {cell(day, String(Number(day.slice(8))), dayLabel.format(at(day)), day.slice(0, 7) !== month)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div role="grid" aria-label={title} className="date-field-months">
              {Array.from({ length: 12 }, (_, i) => {
                const value = `${year}-${String(i + 1).padStart(2, '0')}`;
                return (
                  <div key={value} role="gridcell">
                    {cell(value, monthName.format(at(value)), monthFace.format(at(value)))}
                  </div>
                );
              })}
            </div>
          )}
          <div className="date-field-foot">
            <button type="button" className="hp-link-button press" disabled={!withinBounds(today)} onClick={() => pick(today)}>
              {t(mode === 'day' ? 'common.dateField.today' : 'common.dateField.thisMonth')}
            </button>
            {!required && current && (
              <button type="button" className="hp-link-button press" onClick={() => pick('')}>
                {t('common.dateField.clear')}
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  );
});

function isCalendarOrMonth(mode: DateFieldMode, value: string): boolean {
  return mode === 'day' ? isCalendarDate(value) : isRealMonth(value);
}
