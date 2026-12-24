import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { DeskResult } from './DeskSearchResults';
import { optionId } from './deskDocumentSearchRules';

/**
 * MUT-1838: the desk's search box as a combobox. The dropdown opens on typing or focus, the arrows move through every
 * option, Enter opens one, Esc and a press outside close it and keep the text. At phone width the results are part of
 * the page, so they show whenever there is something to show.
 */
export function useDeskSearchBox({ typed, ready, inline, options, onPick }: { typed: string; ready: boolean; inline: boolean; options: readonly DeskResult[]; onPick: (result: DeskResult) => void }) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The highlighted option belongs to the text it was chosen under: typing drops it.
  const [chosen, setChosen] = useState({ typed, at: -1 });
  const active = chosen.typed === typed ? chosen.at : -1;
  const setActive = (at: number) => setChosen({ typed, at });
  const shown = ready && (inline || open);
  const index = shown && active < options.length ? active : -1;

  useEffect(() => {
    if (!open || inline) return undefined;
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, inline]);
  useEffect(() => {
    if (index >= 0) document.getElementById(optionId(id, index))?.scrollIntoView?.({ block: 'nearest' });
  }, [id, index]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!ready) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!shown) {
        setOpen(true);
        return;
      }
      setActive(Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && index >= 0) {
      event.preventDefault();
      setOpen(false);
      onPick(options[index]!);
    } else if (event.key === 'Escape' && shown) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  };

  const box = {
    id,
    shown,
    active: index,
    typing: () => setOpen(true),
    onBlur: (event: React.FocusEvent) => {
      // Tab away closes; a click inside the results (Try again) does not.
      if (event.relatedTarget && !container.current?.contains(event.relatedTarget as Node)) setOpen(false);
    },
    inputProps: {
      role: 'combobox',
      'aria-expanded': shown,
      'aria-controls': shown ? id : undefined,
      'aria-autocomplete': 'list' as const,
      'aria-activedescendant': index >= 0 ? optionId(id, index) : undefined,
      autoComplete: 'off',
      onKeyDown,
      onFocus: () => setOpen(true),
      onClick: () => setOpen(true),
    },
  };
  // The ref apart from the values a render reads.
  return [box, container] as const;
}
