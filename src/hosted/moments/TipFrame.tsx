import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../../lib/i18n/core';
import { useMomentRendered } from './momentGate';
import './TipCard.css';

/**
 * MUT-1248 / MUT-609 (epic MUT-1222): the body a tip and the invite-your-accountant offer share, so the container, the settle
 * motion (ANIMATION-SPEC section 9.6), the landmark, the ✕, Esc and the focus rules are written once. TipCard.tsx draws tips in
 * it, offers/InviteAccountantOffer.tsx the offer. Apart from TipCard so the offer can import it without a cycle.
 */

/** True one frame after mount, so the box can open from closed (a transition needs a first, closed frame). */
function useEntered(): boolean {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return entered;
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export type TipVariant = 'card' | 'notice';

interface TipFrameProps {
  variant: TipVariant;
  momentId: string;
  leaving: boolean;
  title: string;
  /** The art, drawn at `artSize` px (52 on the card, 48 on the notice). */
  art: (size: number) => ReactNode;
  /** One line under the title; the invite offer has none. */
  body?: string;
  actions: ReactNode;
  /** Closed with Esc or ✕: seen, not touched. */
  onClose: () => void;
}

/**
 * The shared body of a tip and of the invite offer (MUT-609): the container, the settle motion, the landmark, the ✕, Esc and
 * the focus rules. What goes in it (art, copy, buttons) is the caller's.
 */
export function TipFrame({ variant, momentId, leaving, title, art, body, actions, onClose }: TipFrameProps) {
  const t = useT();
  const entered = useEntered();
  useMomentRendered(momentId, !leaving);
  const sectionRef = useRef<HTMLElement>(null);
  const before = useRef<Element | null>(null);

  const rememberFocus = (event: FocusEvent<HTMLElement>) => {
    if (!sectionRef.current?.contains(event.relatedTarget as Node | null)) before.current = event.relatedTarget as Element | null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (variant !== 'card' || event.key !== 'Escape' || leaving) return;
    event.preventDefault();
    event.stopPropagation();
    const back = before.current;
    onClose();
    if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  };

  const size = variant === 'card' ? 52 : 48;
  const open = entered && !leaving;
  return (
    <div className={`hp-tip hp-tip--${variant}`} data-open={open} data-testid={`tip-${variant}`}>
      <div className="hp-tip-clip">
        <section
          ref={sectionRef}
          className={`hp-tip-body${variant === 'notice' ? ' hp-banner hp-banner-info' : ''}`}
          aria-label={title}
          inert={leaving || undefined}
          aria-hidden={leaving || undefined}
          onFocus={rememberFocus}
          onKeyDown={onKeyDown}
        >
          <span className="hp-tip-art" aria-hidden="true">
            {art(size)}
          </span>
          <div className="hp-tip-text">
            <p className="hp-tip-title">{title}</p>
            {body && <p className="hp-tip-copy">{body}</p>}
            <div className="hp-tip-actions">{actions}</div>
          </div>
          {variant === 'card' && (
            <button type="button" className="hp-tip-close press" aria-label={t('hosted.tips.close')} onClick={onClose}>
              <CloseIcon />
            </button>
          )}
          {variant === 'card' && (
            <span className="sr-only" role="status">
              {entered ? title : ''}
            </span>
          )}
        </section>
      </div>
    </div>
  );
}

