import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useLocation } from '@tanstack/react-router';
import { TipIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { trackPrompt } from '../analytics/portalAnalytics';
import { Button } from '../../components/ui/Button';
import { Scene, type SceneName } from '../components/Scene';
import { useChosenMoment, useChosenSlot, useMomentGate, useMomentRendered, useMomentsOn } from './momentGate';
import { answerMoment, recordNotSeen } from './momentLedger';
import { useMomentStore, type NextMoment } from './momentStore';
import { tipIdOf } from './portalMoments';
import { guideOf, useTipAnswers } from './useTipAnswers';
import './TipCard.css';

/**
 * MUT-1248 (epic MUT-1222, ADR-443; ux.md F2, F3, F4; Basel picked "Inside the pause", 2026-12-04): a tip, drawn two ways
 * from one body: the card over the page right after a save (`after_save`, bottom inline-start, 380 px) and the notice on
 * idle Home (`idle`, today's banner spot, grown). Art from Claude Design D1 (52 px on the card, 48 px on the notice); motion
 * from ANIMATION-SPEC section 9.6 (`settle`, 350 ms, nothing overshoots; reduced motion = 200 ms fades).
 *
 *   no timer      a card never closes by itself; it ends on Show me how, Not now, Fewer like this, ✕ or Esc, or by leaving
 *   not a modal   focus is never moved into it; Esc closes it only from inside, and returns focus to where it was
 *   landmark      a `region` after `main`, labelled by the tip's title, read once in a polite live region
 *   drawers       an open drawer hides it (the moment gate); closing the drawer brings it back
 */

/** The settle token's duration (ANIMATION-SPEC section 9): every height change, in and out. */
export const SETTLE_MS = 350;

/** Tips with their own Claude Design art; any other tip keeps the Tip icon every tip had before. */
const TIP_SCENES: Readonly<Record<string, SceneName>> = { scan: 'tip-scan' };

/** After `ms` without a value, still the last one with `leaving` true (the collapse), then null. */
function useCollapse<T>(current: T | null, ms: number): { shown: T | null; leaving: boolean } {
  const [held, setHeld] = useState<T | null>(current);
  if (current !== null && current !== held) setHeld(current);
  const leaving = current === null && held !== null;
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setHeld(null), ms);
    return () => window.clearTimeout(timer);
  }, [leaving, ms]);
  return { shown: current ?? held, leaving };
}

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

interface TipViewProps {
  variant: 'card' | 'notice';
  tip: NextMoment;
  tipId: string;
  leaving: boolean;
}

/** One tip: art, title, body, Show me how, Not now, Fewer like this (and ✕ on the card). */
function TipView({ variant, tip, tipId, leaving }: TipViewProps) {
  const t = useT();
  const entered = useEntered();
  const guide = guideOf(tip.payload.guideId ?? null);
  const answers = useTipAnswers({ tipId, momentId: tip.id, guide });
  useMomentRendered(tip.id, !leaving);
  const sectionRef = useRef<HTMLElement>(null);
  const before = useRef<Element | null>(null);
  const title = t(`hosted.tips.${tipId}.title`);

  const announced = useRef(false);
  useEffect(() => {
    if (announced.current) return;
    announced.current = true;
    trackPrompt('prompt_shown', tipId);
  }, [tipId]);

  const rememberFocus = (event: FocusEvent<HTMLElement>) => {
    if (!sectionRef.current?.contains(event.relatedTarget as Node | null)) before.current = event.relatedTarget as Element | null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (variant !== 'card' || event.key !== 'Escape' || leaving) return;
    event.preventDefault();
    event.stopPropagation();
    const back = before.current;
    answers.close();
    if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  };

  const art = TIP_SCENES[tipId];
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
            {art ? <Scene name={art} size={size} /> : <TipIcon size={size / 2} />}
          </span>
          <div className="hp-tip-text">
            <p className="hp-tip-title">{title}</p>
            <p className="hp-tip-copy">{t(`hosted.tips.${tipId}.body`)}</p>
            <div className="hp-tip-actions">
              {guide && (
                <Button type="button" variant="secondary" size="sm" onClick={answers.showMe}>
                  {t('hosted.tips.showMe')}
                </Button>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={answers.notNow}>
                {t('hosted.tips.notNow')}
              </Button>
              <button type="button" className="hp-link-button hp-tip-fewer press" onClick={() => void answers.fewer()}>
                {t('hosted.tips.fewerLikeThis')}
              </button>
            </div>
          </div>
          {variant === 'card' && (
            <button type="button" className="hp-tip-close press" aria-label={t('hosted.tips.close')} onClick={answers.close}>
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

/** The chosen tip moment for a slot, with its tip id, or null (arbiter off, another moment, the other slot). */
function useChosenTip(slot: 'after_save' | 'idle'): { tip: NextMoment; tipId: string } | null {
  const chosenSlot = useChosenSlot();
  const tip = useChosenMoment((moment) => tipIdOf(moment.source) !== null);
  const open = useMomentGate(tip?.id ?? '');
  const tipId = tip ? tipIdOf(tip.source) : null;
  // Stable between renders: the collapse compares by identity.
  return useMemo(() => (tip && tipId && chosenSlot === slot && open ? { tip, tipId } : null), [tip, tipId, chosenSlot, slot, open]);
}

/**
 * Home's notice when the arbiter chose the tip for the idle slot (MUT-611's banner spot, grown). It collapses in place on an
 * answer, and a notice seen for a second and left untouched when the person leaves the page counts as ignored.
 */
export function TipNotice() {
  const chosen = useChosenTip('idle');
  const { shown, leaving } = useCollapse(chosen, SETTLE_MS);
  const momentId = chosen?.tip.id ?? null;
  useEffect(() => {
    if (momentId === null) return;
    return () => {
      const state = useMomentStore.getState();
      // Gone because the person left the page (not an answer, not a drawer over it): seen and untouched.
      if (state.chosen?.moment.id === momentId && state.shownPosted && !state.drawerOpen) void answerMoment(momentId, 'ignored');
    };
  }, [momentId]);
  return shown ? <TipView key={shown.tip.id} variant="notice" tip={shown.tip} tipId={shown.tipId} leaving={leaving} /> : null;
}

/**
 * The card after a save, mounted once in the shell after `main`. A route change with the card up ends it: ignored when it
 * had been on screen for a second, not seen otherwise.
 */
export function TipSaveCardHost() {
  const on = useMomentsOn();
  const chosen = useChosenTip('after_save');
  const { shown, leaving } = useCollapse(on ? chosen : null, SETTLE_MS);
  const pathname = useLocation({ select: (location) => location.pathname });
  const path = useRef(pathname);
  useEffect(() => {
    if (path.current === pathname) return;
    path.current = pathname;
    const { chosen: current, shownPosted } = useMomentStore.getState();
    if (current?.slot !== 'after_save' || tipIdOf(current.moment.source) === null) return;
    if (shownPosted) void answerMoment(current.moment.id, 'ignored');
    else void recordNotSeen(current);
  }, [pathname]);
  return shown ? <TipView key={shown.tip.id} variant="card" tip={shown.tip} tipId={shown.tipId} leaving={leaving} /> : null;
}
