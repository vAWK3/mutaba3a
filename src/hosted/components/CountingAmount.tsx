import { useLayoutEffect, useRef } from 'react';
import { animate } from 'motion';
import { useLanguage } from '../../lib/i18n/core';
import { parseAmountToMinor } from '../../lib/utils';
import { usePrefersReducedMotion } from '../../lib/motion/mediaQuery';
import type { Currency } from '../api/client';
import { minorToDecimal } from '../format/currencies';
import { formatDecimal } from '../format/DecimalAmount';

/**
 * MUT-309 (Claude Design motion notes 1 and 2): a money figure that counts from what it showed to its new value on the
 * brand spring (stiffness 380, damping 34, mass 1: settles in about 340 ms). The count runs in whole minor units and
 * each frame goes back to a decimal string for Intl (no float reaches the formatter); `.hp-counting` keeps the width
 * steady with tabular numerals. `null` cross-fades to a dash.
 * `delayMs` waits for typing to pause (Record payment's "Left after this": 120 ms); a newer value restarts the wait.
 * Reduced motion cross-fades to the new figure in 150 ms. The moving digits are hidden from screen readers, which
 * read the final figure; nothing is announced (no live region).
 */

const DASH = '—';
const SPRING = { type: 'spring', stiffness: 380, damping: 34, mass: 1, restDelta: 0.5, restSpeed: 1 } as const;
const FADE_MS = 150;

export interface CountingAmountProps {
  /** A canonical decimal string, or null for a dash. */
  value: string | null;
  currency: Currency;
  /** How long to wait after the last change before counting. */
  delayMs?: number;
  /** MUT-1796: show whole currency units (no fraction digits), for a figure stated that way (the VAT line). */
  whole?: boolean;
}

function crossFade(element: HTMLElement) {
  if (typeof element.animate !== 'function') return;
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'linear' });
}

export function CountingAmount({ value, currency, delayMs = 0, whole = false }: CountingAmountProps) {
  const { language } = useLanguage();
  const reduced = usePrefersReducedMotion();
  const digits = useRef<HTMLSpanElement>(null);
  /** The minor units the digits show right now (mid-count included); undefined before the first paint. */
  const showing = useRef<number | null | undefined>(undefined);
  const final = value === null ? DASH : formatDecimal(value, currency, language, whole);

  useLayoutEffect(() => {
    const element = digits.current;
    if (!element) return;
    const settle = () => {
      element.textContent = final;
      showing.current = value === null ? null : parseAmountToMinor(value, currency);
    };
    const from = showing.current;
    if (from === undefined) return settle();
    const to = value === null ? null : parseAmountToMinor(value, currency);
    if (from === to) return settle();
    // A dash, a figure out of a dash, or reduced motion: no count, a 150 ms cross-fade
    if (to === null || from === null || reduced || document.hidden) {
      settle();
      crossFade(element);
      return;
    }
    let controls: { stop: () => void } | null = null;
    const timer = setTimeout(() => {
      controls = animate(from, to, {
        ...SPRING,
        onUpdate: (frame: number) => {
          // The spring may overshoot a little; a figure never passes its target (no "-₪0.03" on the way to 0.00)
          const shown = Math.round(Math.min(Math.max(frame, Math.min(from, to)), Math.max(from, to)));
          showing.current = shown;
          element.textContent = formatDecimal(minorToDecimal(shown, currency), currency, language, whole);
        },
        onComplete: settle,
      });
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controls?.stop();
    };
  }, [value, final, currency, language, reduced, delayMs, whole]);

  return (
    <bdi className="hp-amount">
      <span ref={digits} className="hp-counting" aria-hidden="true" />
      <span className="sr-only">{final}</span>
    </bdi>
  );
}
