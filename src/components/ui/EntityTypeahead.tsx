import { useState, useRef, useEffect, useCallback, useId, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { defaultAutoHighlight } from './typeaheadHighlight';
import './EntityTypeahead.css';

export interface TypeaheadOption<T = unknown> {
  id: string;
  label: string;
  isNew: boolean;
  item?: T;
  /** MUT-2612: this Add row's own words, where a list has two kinds of it. */
  createLabel?: string;
  secondary?: string;
  /** MUT-1031: a short figure at the row's end (a vendor's usual amount), mono and never wrapped. */
  trailing?: string;
  /** MUT-2138: a header above the run of options sharing this key (`label` and an optional icon). Options of one group sit together. */
  group?: { key: string; label: string; icon?: ReactNode };
  /** MUT-2138: picking it doesn't close the list or end the pick: `onSelect` opens a `panel` instead (New category). */
  keepOpen?: boolean;
}

export interface EntityTypeaheadProps<T = unknown> {
  options: TypeaheadOption<T>[];
  inputValue: string;
  onInputChange: (value: string) => void;
  /**
   * May return a promise (e.g. creating the record); Enter waits until it
   * settles. Resolving to false means the pick failed and the typed text is
   * still unpicked.
   */
  onSelect: (option: TypeaheadOption<T>) => void | Promise<unknown>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  createLabel?: string;
  /** MUT-1031: called when the input gains focus (the list opens, unless `openOnFocus` is false). */
  onFocus?: () => void;
  /**
   * MUT-2594: false when focus alone must not open the list, e.g. a field the drawer focuses by itself, whose list
   * would cover what sits under it. A press, typing and Arrow Down still open it. Default true.
   */
  openOnFocus?: boolean;
  /** Called when the input loses focus, before the list closes */
  onBlur?: () => void;
  /** Which option typed text highlights, when the default rule doesn't fit the options */
  autoHighlight?: (options: TypeaheadOption<T>[], typed: string) => number;
  /** The input's id, so a `<label htmlFor>` names it. */
  id?: string;
  /** The id of a hint that describes the input (`aria-describedby`), e.g. why no Add row is offered (MUT-318). */
  describedBy?: string;
  /**
   * Plays the cascade flash on the input each time this value changes (never on mount): the field was filled by
   * another one, e.g. the client from a picked matter (MUT-318, Apple design review A3).
   */
  flashSignal?: number;
  /** Caps what can be typed or pasted (MUT-851: names stop at the API's 200). */
  maxLength?: number;
  /**
   * MUT-2138: content that takes the list's place inside the dropdown (New category's name field); the list stays
   * open while it is set. `close` closes the dropdown and puts focus back on the input.
   */
  panel?: (api: { close: () => void }) => ReactNode;
  /** MUT-2138: the input's accessible name when no `<label htmlFor>` names it. */
  ariaLabel?: string;
  /** MUT-2138: the field failed validation (`aria-invalid`, the error border). */
  invalid?: boolean;
}

function PanelSlot({ render, close }: { render: (api: { close: () => void }) => ReactNode; close: () => void }) {
  return <>{render({ close })}</>;
}

/** Consecutive options sharing a group, each with its index in the flat list (the keyboard walks the flat list). */
function groupRuns<T>(options: TypeaheadOption<T>[]) {
  const runs: { group: TypeaheadOption<T>['group']; items: { option: TypeaheadOption<T>; index: number }[] }[] = [];
  options.forEach((option, index) => {
    const last = runs[runs.length - 1];
    if (last && last.group?.key === option.group?.key && option.group) last.items.push({ option, index });
    else runs.push({ group: option.group, items: [{ option, index }] });
  });
  return runs;
}

// The cues' lengths; EntityTypeahead.css animates over the same spans (--cascade-flash-duration, --create-success-duration).
const CASCADE_FLASH_MS = 500;
const CREATE_SUCCESS_MS = 200;

export function EntityTypeahead<T = unknown>({
  options,
  inputValue,
  onInputChange,
  onSelect,
  placeholder,
  disabled,
  className,
  createLabel,
  onFocus,
  openOnFocus = true,
  onBlur,
  autoHighlight = defaultAutoHighlight,
  id,
  describedBy,
  flashSignal,
  maxLength,
  panel,
  ariaLabel,
  invalid,
}: EntityTypeaheadProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  // 'auto' follows the typed text (autoHighlight); a number is an explicit arrow/mouse choice
  const [highlight, setHighlight] = useState<number | 'auto'>(-1);
  const [typedText, setTypedText] = useState('');
  // Text the user typed that no pick has resolved yet; Enter must not submit it away
  const [typedUnresolved, setTypedUnresolved] = useState(false);
  // A pick whose onSelect is still running (e.g. creating the client); Enter waits
  const [selecting, setSelecting] = useState(false);
  const selectingRef = useRef(false);
  // Enter pressed while that pick was saving: once it is saved, it submits the form
  const enterHeldRef = useRef(false);

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // A cue is a class on the root, restarted on each play and taken off after its span. Toggled on the DOM, not held in
  // state, so playing one never re-renders (and a reduced-motion tint, which never fires animationend, still ends).
  const cueTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const playCue = useCallback((cue: string, ms: number) => {
    const root = rootRef.current;
    if (!root) return;
    clearTimeout(cueTimers.current.get(cue));
    root.classList.remove(cue);
    void root.offsetWidth; // restart the animation if it is still running
    root.classList.add(cue);
    cueTimers.current.set(cue, setTimeout(() => root.classList.remove(cue), ms));
  }, []);
  useEffect(() => {
    const timers = cueTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  const lastFlash = useRef(flashSignal);
  useEffect(() => {
    if (lastFlash.current === flashSignal) return;
    lastFlash.current = flashSignal;
    playCue('cascade-flash', CASCADE_FLASH_MS);
  }, [flashSignal, playCue]);

  // The list is only "open" for the keyboard when something is actually shown. Never while a pick is saving: the input
  // keeps focus then (read-only, A1), and a second pick there would be overwritten when the first one lands (MUT-318).
  const panelOpen = Boolean(panel);
  const isListVisible = isOpen && !selecting && (options.length > 0 || panelOpen);
  // An empty box highlights nothing, even if the last typed text would (a failed pick may have emptied it)
  const autoIndex = inputValue.trim() ? autoHighlight(options, typedText) : -1;
  const highlightedIndex = highlight === 'auto' ? autoIndex : highlight;
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const typed = e.target.value;
    enterHeldRef.current = false;
    onInputChange(typed);
    setIsOpen(true);
    setTypedText(typed);
    const hasText = typed.trim() !== '';
    setHighlight(hasText ? 'auto' : -1);
    setTypedUnresolved(hasText);
  };

  const handleSelectOption = useCallback(
    (option: TypeaheadOption<T>) => {
      if (selectingRef.current) return;
      const result = onSelect(option);
      if (option.keepOpen) return;
      setIsOpen(false);
      setHighlight(-1);
      setTypedUnresolved(false);
      if (!(result instanceof Promise)) return;

      selectingRef.current = true;
      setSelecting(true);
      const settle = (picked: boolean) => {
        selectingRef.current = false;
        setSelecting(false);
        const enterHeld = enterHeldRef.current;
        enterHeldRef.current = false;
        if (!picked) {
          // The text is unpicked again; Enter offers the same option once more
          setTypedText(option.label);
          setTypedUnresolved(true);
          setHighlight('auto');
          return;
        }
        if (option.isNew) playCue('create-success', CREATE_SUCCESS_MS);
        const input = inputRef.current;
        if (enterHeld && input && document.activeElement === input) {
          input.form?.requestSubmit();
        }
      };
      result.then(
        (value) => settle(value !== false),
        () => settle(false)
      );
    },
    [onSelect, playCue]
  );

  // Enter picks the highlighted option. Otherwise it is held while a pick is
  // still being saved (and submits once it is) or while typed text is
  // unpicked; with the field empty or showing a picked value it reaches the
  // surrounding form.
  const handleEnter = (e: React.KeyboardEvent) => {
    if (selectingRef.current) {
      e.preventDefault();
      enterHeldRef.current = true;
      return;
    }
    if (isListVisible && highlightedIndex >= 0 && highlightedIndex < options.length) {
      e.preventDefault();
      handleSelectOption(options[highlightedIndex]);
      return;
    }
    if (typedUnresolved && inputValue.trim() !== '') {
      e.preventDefault();
      setIsOpen(true);
      setHighlight('auto');
      return;
    }
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (panelOpen) {
      // The panel owns the keys while it is open (its own field handles Enter and Escape).
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      handleEnter(e);
      return;
    }
    enterHeldRef.current = false;
    if (!isListVisible) {
      // Escape is left alone so it reaches the surrounding drawer.
      if (e.key === 'ArrowDown') {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlight(highlightedIndex < options.length - 1 ? highlightedIndex + 1 : highlightedIndex);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlight(highlightedIndex > 0 ? highlightedIndex - 1 : highlightedIndex);
        break;
      case 'Escape':
        // Close the list only; without this a drawer's Escape handler also fires and discards the form.
        e.stopPropagation();
        setIsOpen(false);
        setHighlight(-1);
        break;
      case 'Tab':
        setIsOpen(false);
        break;
    }
  };

  const closeAndFocus = () => {
    setIsOpen(false);
    setHighlight(-1);
    inputRef.current?.focus();
  };

  const handleFocus = () => {
    if (openOnFocus) setIsOpen(true);
    onFocus?.();
  };

  const handleBlur = () => {
    onBlur?.();
    // Delay to allow click on dropdown option. Focus may have already moved
    // back to the input by the time this fires (e.g. a quick blur/refocus
    // elsewhere in the form) — don't close a dropdown that reopened since.
    setTimeout(() => {
      if (
        document.activeElement !== inputRef.current &&
        !dropdownRef.current?.contains(document.activeElement)
      ) {
        setIsOpen(false);
      }
    }, 150);
  };

  return (
    <div ref={rootRef} className={cn('entity-typeahead', className)}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        className={cn('input', invalid && 'input-error')}
        value={inputValue}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onFocus={handleFocus}
        // A picked value leaves the input focused, so a click on it opens the list again
        onClick={() => setIsOpen(true)}
        onBlur={handleBlur}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        // Saving a pick keeps focus (and Enter-held submit) on the input: read-only, never disabled (MUT-318 A1)
        readOnly={selecting}
        autoComplete="off"
        role="combobox"
        aria-expanded={isListVisible}
        aria-haspopup="listbox"
        aria-autocomplete="list"
        aria-controls={isListVisible ? listboxId : undefined}
        aria-activedescendant={
          isListVisible && highlightedIndex >= 0 ? optionId(highlightedIndex) : undefined
        }
        aria-busy={selecting || undefined}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
      />

      {isListVisible && (
        <div
          ref={dropdownRef}
          id={listboxId}
          className="entity-typeahead-dropdown"
          role={panel ? undefined : 'listbox'}
        >
          {panel
            ? <PanelSlot render={panel} close={closeAndFocus} />
            : groupRuns(options).map((run) => {
                const rows = run.items.map(({ option, index }) => (
                  <button
                    key={option.id}
                    id={optionId(index)}
                    type="button"
                    className={cn(
                      'entity-typeahead-option',
                      highlightedIndex === index && 'highlighted',
                      option.isNew && 'is-new'
                    )}
                    // MUT-874: focus stays on the input through a mouse or touch pick
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectOption(option)}
                    onMouseEnter={() => setHighlight(index)}
                    role="option"
                    aria-selected={highlightedIndex === index}
                    aria-setsize={options.length}
                    aria-posinset={index + 1}
                  >
                    {option.isNew && option.keepOpen ? (
                      <span className="entity-typeahead-create-label">{option.label}</span>
                    ) : option.isNew ? (
                      <>
                        <span className="entity-typeahead-create-label">
                          {option.createLabel ?? (createLabel || '+')}:
                        </span>
                        <span className="entity-typeahead-name">{option.label}</span>
                      </>
                    ) : (
                      <>
                        <span className="entity-typeahead-name">{option.label}</span>
                        {option.secondary && (
                          <span className="entity-typeahead-secondary">
                            {option.secondary}
                          </span>
                        )}
                        {option.trailing && (
                          <bdi className="entity-typeahead-trailing" dir="ltr">
                            {option.trailing}
                          </bdi>
                        )}
                      </>
                    )}
                  </button>
                ));
                if (!run.group) return rows;
                const headerId = `${listboxId}-group-${run.group.key}`;
                return (
                  <div key={`group-${run.group.key}`} role="group" aria-labelledby={headerId}>
                    <div id={headerId} className="entity-typeahead-group" role="presentation">
                      {run.group.icon}
                      <span>{run.group.label}</span>
                    </div>
                    {rows}
                  </div>
                );
              })}
        </div>
      )}
    </div>
  );
}
