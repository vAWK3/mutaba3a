import { useT } from '../../../lib/i18n';

/** Privacy, said once and plainly. */
export function PrivacyBand() {
  const t = useT();

  return (
    <section data-part="privacy" aria-labelledby="privacy-title" className="landing-section landing-privacy-band">
      <div className="landing-container landing-privacy-band-inner">
        <h2 id="privacy-title" className="landing-privacy-title">
          {t('landing.privacy.title')}
        </h2>
        <p className="landing-privacy-body">{t('landing.privacy.body')}</p>
        <p className="landing-privacy-sign-in">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span>{t('landing.privacy.signIn')}</span>
        </p>
      </div>
    </section>
  );
}
