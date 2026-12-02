import { useLanguage, useT } from '../../../lib/i18n';
import { malafatLocaleOf, malafatUrl } from '../../../content/malafatLinks';

/**
 * Mutaba3a connects to Malafat (MUT-174): a band in the privacy band's look
 * (no screens: a mock of another product's screens would drift from it; only Malafat's own mark, MUT-1050, served from
 * `public/brand/` and never hotlinked; the band is the page's inverse, ink on a light page and paper on a dark one, so
 * the file swaps the other way round from the portal's), for
 * law firms and accounting offices. The capture claim is tied to a hosted
 * account and the phone app, so it never contradicts the free app above it;
 * nothing is said to happen automatically, because a captured payment waits
 * unallocated for the firm (MUT-61). One link leaves for malafat.app.
 */
export function MalafatSection() {
  const t = useT();
  const { language } = useLanguage();
  const href = malafatUrl({ locale: malafatLocaleOf(language), medium: 'landing', content: 'landing-section' });

  return (
    <section data-part="malafat" aria-labelledby="malafat-title" className="landing-section landing-privacy-band landing-malafat">
      <div className="landing-container">
        <span className="landing-malafat-mark" aria-hidden="true">
          <img className="landing-malafat-mark-on-ink" src="/brand/malafat-mark-on-dark.svg" alt="" width={40} height={40} />
          <img className="landing-malafat-mark-on-paper" src="/brand/malafat-mark.svg" alt="" width={40} height={40} />
        </span>
        <h2 id="malafat-title" className="landing-privacy-title">
          {t('landing.malafat.title')}
        </h2>
        <p className="landing-privacy-body">{t('landing.malafat.body')}</p>
        <p className="landing-malafat-link-line">
          <a className="landing-band-link" href={href} target="_blank" rel="noopener noreferrer">
            {t('landing.malafat.link')}{' '}
            <span className="sr-only">{t('common.opensInNewTab')}</span>
          </a>
        </p>
      </div>
    </section>
  );
}
