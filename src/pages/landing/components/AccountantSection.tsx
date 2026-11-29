import { useT } from '../../../lib/i18n';
import { LandingScene } from './LandingScene';

/**
 * Sharing with the accountant, from the owner's side only (2026-11 refresh): one small card, not a chapter. The
 * accountant's own desk is sold to accountants directly and has no place on this page.
 */
export function AccountantSection() {
  const t = useT();
  return (
    <section data-part="chapter-accountant" aria-labelledby="chapter-accountant-title" className="landing-section landing-accountant">
      <div className="landing-container">
        <div className="landing-accountant-card">
          <LandingScene name="accountantShare" size={120} />
          <div className="landing-accountant-copy">
            <h2 id="chapter-accountant-title" className="landing-accountant-title">
              {t('landing.chapters.accountant.title')}
            </h2>
            <p className="landing-accountant-body">{t('landing.chapters.accountant.body')}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
