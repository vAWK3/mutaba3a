import { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { useT } from '../../lib/i18n/core';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  debounceMs?: number;
  /** Each keystroke as it happens, before the pause `onChange` waits for. */
  onType?: (value: string) => void;
  /** More attributes for the input itself (the desk's combobox, MUT-1838). */
  inputProps?: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>;
}

export interface SearchInputRef {
  focus: () => void;
}

export const SearchInput = forwardRef<SearchInputRef, SearchInputProps>(
  function SearchInput({ value, onChange, placeholder, debounceMs = 200, onType, inputProps }, ref) {
    const t = useT();
    const defaultPlaceholder = placeholder ?? t('common.search');
    const [localValue, setLocalValue] = useState(value);
    const timeoutRef = useRef<number | undefined>(undefined);
    const inputRef = useRef<HTMLInputElement>(null);

    // Expose focus method via ref
    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
    }));

    useEffect(() => {
      setLocalValue(value);
    }, [value]);

    const handleChange = (newValue: string) => {
      setLocalValue(newValue);
      onType?.(newValue);

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }

      timeoutRef.current = window.setTimeout(() => {
        onChange(newValue);
      }, debounceMs);
    };

    useEffect(() => {
      return () => {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
        }
      };
    }, []);

    return (
      <div className="search-input">
        <SearchIcon />
        <input
          ref={inputRef}
          type="text"
          value={localValue}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={defaultPlaceholder}
          aria-label={defaultPlaceholder}
          {...inputProps}
        />
        {localValue && (
          <button
            type="button"
            aria-label={t('common.clearSearch')}
            onClick={() => {
              setLocalValue('');
              onType?.('');
              onChange('');
            }}
            className="btn-ghost"
            style={{ padding: 0, width: 20, height: 20 }}
          >
            <XIcon />
          </button>
        )}
      </div>
    );
  }
);

function SearchIcon() {
  return (
    <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} style={{ color: 'var(--muted)', flexShrink: 0 }}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
    </svg>
  );
}
