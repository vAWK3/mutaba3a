import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './SegmentedControl.css';

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  /** An icon instead of the visible text; `label` stays the accessible name and the hover title. */
  icon?: ReactNode;
  /** Shown but not choosable (MUT-175: Year before stage 3); still reachable, so its hint can be read. */
  disabled?: boolean;
  /** Why it is disabled, said to assistive tech and on hover ("Unlocks in December"). */
  hint?: string;
  /** MUT-2141 (chips): a small mark after the label (the why-mark), hidden from assistive tech: `name` carries it in words. */
  trailing?: ReactNode;
  /** MUT-2141: the accessible name when it says more than the label ("Transaction invoice, suggested: …"). */
  name?: string;
  /** MUT-2141: a hover title that is not a disabled reason. */
  tip?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedControlOption<T>[];
  /** Null while nothing is chosen yet (MUT-2763): the first option then takes the Tab stop. */
  value: T | null;
  onChange: (value: T) => void;
  /** A disabled option was tapped or arrowed onto: show its hint where everyone can see it. */
  onDisabledChoice?: (value: T) => void;
  /** Accessible name when there is no visible label element. */
  ariaLabel?: string;
  /** id of the element that labels the group (the settings row label). */
  labelledBy?: string;
  className?: string;
  /**
   * `chips` (MUT-2141): separate wrapping chips for a choice of document, not a sliding switch; the selected one takes the
   * Selected colours with no tick, labels are never cut. Same radiogroup and keys.
   */
  layout?: 'segmented' | 'chips';
}

/**
 * A single-select radiogroup with a sliding highlight, for a small fixed set
 * of mutually exclusive choices (Settings > Preferences: language, theme).
 * The thumb animates on the brand's toggle spring (--ease-spring,
 * --duration-toggle, both zeroed under prefers-reduced-motion in theme.css)
 * — critically damped, no overshoot, since this is a flat state switch, not
 * a flick gesture (MUT-139). Arrow keys follow the reading direction and move
 * focus with the choice (MUT-175).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  onDisabledChoice,
  ariaLabel,
  labelledBy,
  className,
  layout = 'segmented',
}: SegmentedControlProps<T>) {
  const chips = layout === 'chips';
  const nothingChosen = !options.some((option) => option.value === value);
  const groupRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);

  // Measuring the selected option's DOM geometry requires a laid-out DOM — not
  // available at render time — so this moves the thumb by mutating its style
  // directly (TruncatedTitle's pattern), never through setState, which is
  // what react-hooks/set-state-in-effect actually polices.
  useLayoutEffect(() => {
    if (chips) return;
    const el = groupRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    const thumb = thumbRef.current;
    if (thumb) thumb.style.visibility = el ? '' : 'hidden';
    if (el && thumb) {
      thumb.style.transform = `translateX(${el.offsetLeft}px)`;
      thumb.style.width = `${el.offsetWidth}px`;
    }
  }, [value, options, chips]);

  const choose = (option: SegmentedControlOption<T>) => {
    if (option.disabled) onDisabledChoice?.(option.value);
    else if (option.value !== value) onChange(option.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let nextIndex: number | null = null;
    if (event.key === forward || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % options.length;
    } else if (event.key === back || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + options.length) % options.length;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      choose(options[nextIndex]);
      groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus();
    }
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={labelledBy}
      className={['segmented-control', chips && 'segmented-control-chips', className].filter(Boolean).join(' ')}
    >
      {!chips && <span ref={thumbRef} className="segmented-control-thumb" aria-hidden="true" />}
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={option.disabled || undefined}
            aria-description={option.hint}
            aria-label={option.name ?? (option.icon ? option.label : undefined)}
            title={option.hint ?? option.tip ?? (option.icon ? option.label : undefined)}
            data-selected={selected || undefined}
            tabIndex={selected || (nothingChosen && index === 0) ? 0 : -1}
            className="segmented-control-option"
            onClick={() => choose(option)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {option.icon ?? option.label}
            {option.trailing && (
              <span className="segmented-control-trailing" aria-hidden="true">
                {option.trailing}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
