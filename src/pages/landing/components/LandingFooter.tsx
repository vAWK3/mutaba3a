import { useLanguage, useT } from '../../../lib/i18n';
import { localizedPath } from '../seo/languages';

/** The legal pages have no Hebrew (ADR-695): a Hebrew footer links their Arabic pages, as the help centre's does. */
export function LandingFooter() {
  const t = useT();
  const { language } = useLanguage();
  const sitePath = (path: string) => localizedPath(path, language === 'en' ? 'en' : 'ar');

  return (
    <footer className="landing-footer">
      <div className="landing-container">
        <div className="landing-footer-content">
          <span className="landing-footer-brand">{t('landing.footer.copyright')}</span>
          <div className="landing-footer-links">
            <a href={sitePath('/privacy')}>{t('landing.footer.privacy')}</a>
            <a href={sitePath('/terms')}>{t('landing.footer.terms')}</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
