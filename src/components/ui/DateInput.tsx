import { forwardRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { DateField } from './DateField';

/** `dir` is left out on purpose: the shown date follows the page's direction like any other text. */
export type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'dir'>;

/**
 * The event-shaped door to DateField (MUT-588), for what is written like a native input: `value` / `defaultValue`,
 * `onChange(event)` reading `event.target.value` (`YYYY-MM-DD`), a ref to the field, react-hook-form's `{...field}`.
 * It is no native `<input type="date">` any more: the calendar and the text are DateField's. New code that is not
 * handed an input's props should use DateField directly (`onValueChange(value)`).
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput({ value, defaultValue, onChange, name, ...rest }, ref) {
  const controlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => String(defaultValue ?? ''));
  const current = controlled ? String(value ?? '') : uncontrolledValue;

  const handle = (next: string) => {
    if (!controlled) setUncontrolledValue(next);
    // What a native input's change event carries to a handler: the new value and the field's name.
    const target = { value: next, name: name ?? '', id: rest.id ?? '' };
    onChange?.({ target, currentTarget: target, type: 'change' } as unknown as ChangeEvent<HTMLInputElement>);
  };

  return <DateField {...rest} ref={ref} name={name} value={current} onValueChange={handle} min={asText(rest.min)} max={asText(rest.max)} />;
});

const asText = (bound: string | number | undefined) => (bound === undefined ? undefined : String(bound));
