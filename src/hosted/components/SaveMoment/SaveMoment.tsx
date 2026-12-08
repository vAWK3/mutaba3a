import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../../lib/i18n/core';
import { focusablesWithin } from '../../../lib/dom/focusable';
import { isolate, isolateAmount } from '../../../lib/utils';
import { Scene } from '../Scene';
import { COUNTDOWN_MS, useSaveMoment, type ActiveSaveMoment } from './saveMomentStore';
import './SaveMoment.css';

/**
 * MUT-628: the portal's save confirmation (MUT-627's behaviour, MUT-626's art and motion, ANIMATION-SPEC section 7).
 * A modal over the drawer: the type's scene, "[amount] for [profile] as [type]", Undo with a 6 s draining fill, and
 * Confirm. Escape is Undo; Enter is Confirm (on Undo itself Enter keeps its button meaning). Focus starts on Confirm,
 * is trapped, and goes back to where it was. Reduced motion: the drawing is still and Undo counts down in its label.
 */

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Whole seconds left, 6 down to 1, from a requestAnimationFrame loop that only renders when the number changes. */
function useSecondsLeft(startedAt: number, running: boolean): number {
  const [seconds, setSeconds] = useState(() => Math.ceil(COUNTDOWN_MS / 1000));
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const tick = () => {
      const left = Math.max(1, Math.ceil((COUNTDOWN_MS - (Date.now() - startedAt)) / 1000));
      setSeconds(left);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [startedAt, running]);
  return seconds;
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SaveMomentView({ moment }: { moment: ActiveSaveMoment }) {
  const { t, language } = useLanguage();
  const confirm = useSaveMoment((state) => state.confirm);
  const undo = useSaveMoment((state) => state.undo);
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const [reduced] = useState(prefersReducedMotion);
  const counting = moment.phase === 'countdown';
  const seconds = useSecondsLeft(moment.startedAt, reduced && counting);

  // Focus starts on Confirm; whatever had it (the drawer's Save) gets it back when the moment leaves.
  useEffect(() => {
    const before = document.activeElement;
    const dialog = dialogRef.current;
    confirmRef.current?.focus({ preventScroll: true });
    return () => {
      // Only if nothing else took focus meanwhile (a notice's Show, the next drawer).
      const active = document.activeElement;
      const free = !active || active === document.body || dialog?.contains(active);
      if (free && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  // Focus never leaves the dialog during the countdown (the drawer behind stays out of reach); once Done plays it may.
  useEffect(() => {
    if (!counting) return;
    const keep = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) confirmRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', keep);
    return () => document.removeEventListener('focusin', keep);
  }, [counting]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!counting) {
      if (event.key === 'Tab') event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      undo();
    } else if (event.key === 'Enter' && event.target !== undoRef.current) {
      event.preventDefault();
      event.stopPropagation();
      confirm();
    } else if (event.key === 'Tab' && dialogRef.current) {
      const items = focusablesWithin(dialogRef.current);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) {
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const type = moment.kind;
  const line = t(type === 'expense' ? 'hosted.saveMoment.lineExpense' : 'hosted.saveMoment.lineIncome', {
    amount: isolateAmount(moment.amount),
    profile: isolate(moment.profileName),
  });
  const undoLabel = reduced && counting ? t('hosted.saveMoment.undoCountdown', { seconds: new Intl.NumberFormat('en-US').format(seconds) }) : t('hosted.saveMoment.undo');

  return createPortal(
    <div
      ref={dialogRef}
      className={`sm sm--${moment.tone} sm--${type} sm--${moment.phase}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sm-line"
      lang={language}
      data-testid="save-moment"
      data-phase={moment.phase}
      data-tone={moment.tone}
      onKeyDown={onKeyDown}
    >
      <div className="sm-band" aria-hidden="true" />
      <div className="sm-content">
        <div className="sm-art">
          <Scene name={type === 'expense' ? 'save-expense' : 'save-income'} />
        </div>
        <p className="sm-line" id="sm-line">
          {line}
        </p>
        <span className="sm-sr" role="status">
          {t('hosted.saveMoment.announcement', { line })}
        </span>
        <div className="sm-actions">
          <div className="sm-buttons">
            <button type="button" ref={undoRef} className="sm-undo press" onClick={undo} disabled={!counting} data-testid="save-moment-undo">
              <span className="sm-drain" aria-hidden="true" />
              <span className="sm-label">{undoLabel}</span>
            </button>
            <button type="button" ref={confirmRef} className="sm-confirm press" onClick={confirm} aria-disabled={!counting || undefined} data-testid="save-moment-confirm">
              {t('hosted.saveMoment.confirm')}
            </button>
          </div>
          <div className="sm-done" role="status" aria-live="polite" data-testid="save-moment-done">
            {moment.phase === 'done' && (
              <>
                <CheckIcon />
                <span>{t('hosted.saveMoment.done')}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Mounted once in the shell (signed in and signed out): shows whichever save confirmation is open. */
export function SaveMomentHost() {
  const active = useSaveMoment((state) => state.active);
  if (!active) return null;
  return <SaveMomentView key={active.token} moment={active} />;
}
