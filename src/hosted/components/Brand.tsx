import { useEffect, useRef } from 'react';
import { LanguageIcon } from '../../components/icons/generated';
import { usePrefersReducedMotion } from '../../lib/motion/mediaQuery';
import { trackLanguageChanged } from '../analytics/settingsAnalytics';
import { useLanguage, useT } from '../../lib/i18n/core';
import { LANGUAGE_NAMES, LANGUAGE_SHORT_NAMES, isRtlLanguage, portalLanguages } from '../../lib/i18n/languages';
import { Wordmark as BrandWordmark } from '../../components/brand/Wordmark';
import { BrandName } from '../../components/brand/Logotype';

/** Sign-in, setup, terms-update and the boot screens: the Arabic name stays at today's 20px (design D3). */
const PAGE_MARK_SIZE = 40;

/**
 * The portal's lockup: the shared Brand v2 Wordmark with the portal's styles (MUT-104), naming the
 * product as the active language writes it, MTB3A or متابعة (MUT-402). You › App passes its own size (MUT-426 D3).
 */
export function Wordmark({ className = '', markSize = PAGE_MARK_SIZE }: { className?: string; markSize?: number }) {
  const { language } = useLanguage();
  return (
    <BrandWordmark
      name={<BrandName language={language} />}
      markSize={markSize}
      className={`hp-wordmark ${className}`.trim()}
      markClassName="hp-wordmark-mark"
    />
  );
}

/**
 * The tab title: the product name as the active language writes it (MUT-402 D3). hosted.html's
 * static متابعة shows only until the bundle runs; per-page portal titles are out of scope. The
 * portal never imports the app's hooks (hosted-portal.md §8), so this is its own effect.
 */
export function PortalTitle() {
  const title = useT()('hosted.brand');
  useEffect(() => {
    document.title = title;
  }, [title]);
  return null;
}

/** عربي | עברית | EN, each in its own script (MUT-686 D4/D16); עברית only while VITE_HEBREW_UI is on. An explicit choice, so it persists in this browser (auth-states E4). */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <div className="hp-lang" role="group" aria-label={t('hosted.shell.language')}>
      {portalLanguages().map((value) => (
        <button
          key={value}
          type="button"
          lang={value}
          aria-pressed={language === value}
          className={language === value ? 'press hp-lang-on' : 'press'}
          onClick={() => setLanguage(value)}
        >
          {LANGUAGE_SHORT_NAMES[value]}
        </button>
      ))}
    </div>
  );
}

/** The page's content cross-fades for this long when the language changes (instant under reduced motion). */
export const LANGUAGE_FADE_MS = 200;

/**
 * MUT-1577 (ADR-49x): the language control as Settings and the first screens carry it: the globe and the endonyms
 * (never translated), a radio group named «اللغة», each option with its own `lang`, 44 px, roving tabindex. The arrows
 * follow the visual direction (in a right-to-left language Right is the previous option) and select as they move, as a
 * radio group does. A press switches at once: the content cross-fades 200 ms, focus and scroll stay on the control.
 * Saving as the chosen flag and the account locale is `setLanguage`'s (HostedLanguageProvider), which retries silently.
 */
export function LanguageControl({ source = 'settings' }: { source?: 'settings' | 'first_run' }) {
  const { language, setLanguage, t } = useLanguage();
  const reduced = usePrefersReducedMotion();
  const options = portalLanguages();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const choose = (next: (typeof options)[number], focusIndex?: number) => {
    if (next === language) return;
    trackLanguageChanged(language, next, source);
    setLanguage(next);
    const content = document.querySelector('main');
    if (!reduced && content && typeof content.animate === 'function') content.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: LANGUAGE_FADE_MS, easing: 'ease-out' });
    if (focusIndex !== undefined) refs.current[focusIndex]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const rtl = isRtlLanguage(language);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' ? (rtl ? -1 : 1) : event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    choose(options[next], next);
  };

  return (
    <div className="hp-langctl" role="radiogroup" aria-label={t('hosted.shell.language')}>
      <LanguageIcon size={22} className="hp-langctl-icon" />
      <div className="hp-langctl-options">
        {options.map((value, index) => (
          <button
            key={value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            lang={value}
            aria-checked={language === value}
            tabIndex={language === value ? 0 : -1}
            className={language === value ? 'press hp-langctl-on' : 'press'}
            onClick={() => choose(value, index)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {LANGUAGE_NAMES[value]}
          </button>
        ))}
      </div>
    </div>
  );
}
