import type { ReactNode, Ref } from 'react';
import { useLanguage } from '../../../lib/i18n';
import { hostedPortalUrl } from '../../../lib/goHosted';
import { ClientsListMock } from './mocks';
import { HomeAppAction } from '../site/HomeSections';
import './HeroSection.css';

interface HeroSectionProps {
  /** MUT-2260: what sits beside the headline; the VAT calculator on the home, the clients mock by default. */
  visual?: ReactNode;
  /** The primary CTA, for the header bar to watch (MUT-77). */
  ctaRef?: Ref<HTMLAnchorElement>;
  /** MUT-369: the portal's signup page while signup is open; null keeps "Request an account". */
  signupUrl?: string | null;
  /** MUT-731: the free Starter plan is on, so the hero says it. */
  starter?: boolean;
}

/**
 * Hosted-only hero (MUT-? landing rewrite): one account, reached either by
 * requesting one (most visitors) or signing in / getting the phone app (people
 * whose organization already has one). While self-service signup is open
 * (MUT-369) the primary action is "Create an account" on the portal; otherwise
 * it is "Request an account". Never a direct download.
 */
export function HeroSection({ ctaRef, signupUrl = null, starter = false, visual }: HeroSectionProps) {
  const { t } = useLanguage();
  const portalUrl = hostedPortalUrl();

  return (
    <section data-part="hero" aria-labelledby="hero-title" className="landing-section landing-hero">
      <div className="landing-container">
        <div className="hero-layout">
          <div className="hero-content">
            <h1 id="hero-title" className="landing-headline-large">
              <span className="hero-headline-line">{t('landing.hero.headlineLine1')}</span>{' '}
              <span className="hero-headline-line">{t('landing.hero.headlineLine2')}</span>
            </h1>
            <p className="landing-subheadline-large">{t(starter ? 'landing.hero.subheadlineStarter' : 'landing.hero.subheadline')}</p>

            <div className="hero-cta">
              {signupUrl ? (
                <a ref={ctaRef} href={signupUrl} target="_blank" rel="noopener noreferrer" className="hero-cta-primary">
                  <span className="hero-cta-label">{t(starter ? 'landing.hero.ctaStarter' : 'landing.hero.ctaCreate')}</span>
                  <span className="sr-only"> {t('common.opensInNewTab')}</span>
                </a>
              ) : (
                <a ref={ctaRef} href="#get-it" className="hero-cta-primary">
                  <span className="hero-cta-label">{t('landing.hero.ctaRequest')}</span>
                </a>
              )}
              {portalUrl && (
                <a href={portalUrl} target="_blank" rel="noopener noreferrer" className="hero-cta-alt">
                  {t('landing.hero.ctaSignIn')}
                </a>
              )}
            </div>
            <HomeAppAction />
            {starter && <p className="hero-cta-note">{t('landing.hero.altNoteStarter')}</p>}
          </div>

          <div className="hero-visual">
            {visual ?? <ClientsListMock />}
          </div>
        </div>
      </div>
    </section>
  );
}
