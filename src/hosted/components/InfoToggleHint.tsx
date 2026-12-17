import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { InfoIcon } from '../../components/icons/generated';
import { Unfold } from './Unfold';

/**
 * MUT-1578: an (i) beside a switch row and the one line it opens under the row (an inline disclosure, not a tooltip).
 * The (i) is its own 44 px button, separate from the switch; `aria-expanded` and `aria-controls` tie it to the line,
 * which is a `role="note"`. A second tap, Escape or a tap outside closes it. `onOpen` runs once per opening.
 * Children are the switch row (a `RowSwitch`), with the (i) laid just before its switch; a row with a wider control takes
 * the (i) as a function child and places it before that control itself.
 */
export interface InfoToggleHintProps {
  /** The line the (i) opens. */
  line: string;
  /** The (i)'s accessible name. */
  label: string;
  onOpen?: () => void;
  children: ReactNode | ((info: ReactNode) => ReactNode);
}

export function InfoToggleHint({ line, label, onOpen, children }: InfoToggleHintProps) {
  const lineId = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const toggle = () => {
    if (!open) onOpen?.();
    setOpen((current) => !current);
  };

  const info = (
    <button type="button" className="hp-info-button press" aria-label={label} aria-expanded={open} aria-controls={lineId} onClick={toggle}>
      <InfoIcon size={20} />
    </button>
  );

  return (
    <div className="hp-info-toggle" ref={root}>
      {typeof children === 'function' ? (
        children(info)
      ) : (
        <div className="hp-info-row">
          {children}
          {info}
        </div>
      )}
      <Unfold open={open} id={lineId}>
        <p role="note" className="hp-info-line">
          {line}
        </p>
      </Unfold>
    </div>
  );
}
