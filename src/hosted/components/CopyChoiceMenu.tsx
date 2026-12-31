import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import type { CopyChoice, DownloadCheck } from '../data/afterIssue';
import { formatDay } from '../format/dates';

/**
 * MUT-2800 (option B): what Download opens once an original has gone out: what goes out as what, then Copy and Certified
 * copy; one press downloads. Placed by the caller, above the button that opened it.
 */
export function CopyChoiceMenu({ copies, timeZone, onPick, onClose }: { copies: NonNullable<DownloadCheck['copies']>; timeZone: string; onPick: (mark: CopyChoice) => void; onClose: () => void }) {
  const { t, language } = useLanguage();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      // The opening button toggles itself.
      if (!panel.current?.parentElement?.contains(event.target as Node)) close.current();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close.current();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items[to]?.focus();
  };

  const single = copies.original + copies.given === 1;
  const facts = single
    ? copies.givenAt ? [t('hosted.copies.given', { d: formatDay(new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(copies.givenAt)), language) })] : []
    : [...(copies.original > 0 ? [t('hosted.copies.originalN', { n: String(copies.original) })] : []), t('hosted.copies.givenN', { n: String(copies.given) })];

  return (
    <div ref={panel} className="hp-popover hp-menu-up hp-grow-from-end hp-copy-menu" role="menu" aria-label={t('hosted.issue.list.download')} onKeyDown={onKeyDown} data-testid="copy-choice">
      {facts.length > 0 && (
        <>
          {facts.map((line) => (
            <p key={line} className="hp-copy-fact" role="presentation">
              {line}
            </p>
          ))}
          <hr className="hp-menu-divider" />
        </>
      )}
      <button type="button" role="menuitem" className="hp-menu-item press" onClick={() => onPick('COPY')} data-testid="copy-choice-copy">
        {t('hosted.issue.history.mark.copy')}
      </button>
      {copies.choices.includes('CERTIFIED_COPY') && (
        <button type="button" role="menuitem" className="hp-menu-item press" onClick={() => onPick('CERTIFIED_COPY')} data-testid="copy-choice-certified">
          {t('hosted.copies.certified')}
        </button>
      )}
    </div>
  );
}
