import { useT } from '../../../lib/i18n';
import { useSitePath } from '../useSitePath';

export function LandingFooter() {
  const t = useT();
  const sitePath = useSitePath();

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
