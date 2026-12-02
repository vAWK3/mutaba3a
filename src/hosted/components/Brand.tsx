import { useEffect } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import { LANGUAGE_SHORT_NAMES, PORTAL_LANGUAGES } from '../../lib/i18n/languages';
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
      {PORTAL_LANGUAGES.map((value) => (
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
