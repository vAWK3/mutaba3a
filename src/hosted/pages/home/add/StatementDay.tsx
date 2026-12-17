import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';
import { STATEMENT_DAYS } from '../../../data/statementRows';

/**
 * MUT-2090 (`ux.md` 4.2, section 5): the statement-day control, one for the account's row on Home and the account's own
 * drawer. Automatic, then 1 to 28 in a grid; the chosen one is `aria-pressed`. One press saves (the host does that). Arrows
 * move between days (left and right follow the page's direction), Tab leaves, Escape closes. No animation.
 * `chosen` is the day the person set (null = Automatic); `auto` is the day the server expects while it learns.
 */
export function StatementDay({
  chosen,
  auto,
  pending,
  onPick,
  onClose,
  focusFirst = true,
}: {
  chosen: number | null;
  auto?: number | undefined;
  pending: boolean;
  onPick: (day: number | null) => void;
  /** Escape. Omitted where nothing closes (the account's drawer): Escape then reaches the drawer. */
  onClose?: (() => void) | undefined;
  focusFirst?: boolean;
}) {
  const { t } = useLanguage();
  const root = useRef<HTMLDivElement>(null);
  // The same button list in document order: Automatic, then 1 to 28.
  const buttons = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('button[data-day]') ?? []);
  const current = chosen === null ? 0 : chosen;

  useEffect(() => {
    if (focusFirst) buttons()[current]?.focus();
    // opened once; later renders never move focus
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = (to: number) => {
    const all = buttons();
    const next = all[Math.min(Math.max(to, 0), all.length - 1)];
    next?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = buttons();
    const at = all.findIndex((b) => b === document.activeElement);
    if (at < 0) return;
    const rtl = root.current ? getComputedStyle(root.current).direction === 'rtl' : false;
    switch (event.key) {
      case 'ArrowRight':
        move(at + (rtl ? -1 : 1));
        break;
      case 'ArrowLeft':
        move(at + (rtl ? 1 : -1));
        break;
      case 'ArrowDown':
        move(at === 0 ? 1 : at + 7);
        break;
      case 'ArrowUp':
        move(at <= 7 ? 0 : at - 7);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(all.length - 1);
        break;
      case 'Escape':
        if (!onClose) return;
        event.stopPropagation();
        onClose();
        return;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div ref={root} className="hp-day" role="group" aria-label={t('hosted.home.statements.day')} onKeyDown={onKeyDown}>
      <p className="hp-day-title">{t('hosted.home.statements.day')}</p>
      <button type="button" data-day="auto" className="hp-day-auto" aria-pressed={chosen === null} tabIndex={chosen === null ? 0 : -1} disabled={pending} onClick={() => onPick(null)}>
        {auto === undefined ? t('hosted.home.statements.autoBare') : t('hosted.home.statements.auto', { n: auto })}
      </button>
      <div className="hp-day-grid">
        {STATEMENT_DAYS.map((day) => (
          <button key={day} type="button" data-day={day} aria-pressed={chosen === day} tabIndex={chosen === day ? 0 : -1} disabled={pending} onClick={() => onPick(day)}>
            {day}
          </button>
        ))}
      </div>
    </div>
  );
}
