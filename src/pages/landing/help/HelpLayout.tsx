/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import type { SiteTool } from '../../../lib/analytics/siteAcquisition';
import '../LandingPage.css';
import './help.css';
import { Wordmark } from '../../../components/brand/Wordmark';
import { BrandName } from '../../../components/brand/Logotype';
import { hostedPortalUrl } from '../../../lib/goHosted';
import type { HelpCluster, HelpLanguage } from '../../../content/help/types.ts';
import { localizedPath } from '../seo/languages';
import { useLandingDoors } from '../signupDoor';
import { HELP_COPY, LANGUAGE_NAMES, SUPPORT_EMAIL } from './copy';
import { useHelpCopy, useHelpLanguage } from './HelpShell';
import { SITE_COPY } from '../site/siteCopy';
import { liveFeatures } from '../site/siteContent';

/**
 * MUT-692, layout A (Basel's pick, 2026-12-02): the help centre's frame. Header with the wordmark, Help, Sign in
 * (desktop), the language switch (links, only the page's languages) and Create an account; the page; the support
 * line; the footer. Everything is a real link, so it works with JavaScript off (the prerendered page).
 */

const BAR_MARK_SIZE = 32;

/** A help path (`/help`, `/help/<slug>`) in `language`. */
export const helpHref = (path: string, language: HelpLanguage) => localizedPath(path, language);

/** The landing and legal pages are Arabic and English only: a Hebrew reader goes to the Hebrew help centre (ux.md 14). */
function homeHref(language: HelpLanguage): string {
  return language === 'he' ? helpHref('/help', 'he') : localizedPath('/', language);
}

const siteLanguage = (language: HelpLanguage): 'ar' | 'en' => (language === 'en' ? 'en' : 'ar');

/**
 * The one signup button: always Create an account (never a plan's name, MUT-692 AC); while signup is closed, Request an
 * account on the landing's form, as the landing's own header does. The portal has no Hebrew yet (MUT-686), so a Hebrew
 * page opens its Arabic signup.
 */
function SignupButton({ site, tool }: { site?: 'tool' | 'feature' | 'blog' | undefined; tool?: SiteTool | undefined }) {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  // MUT-2266: the link says which page brought the person, in the page's own language (Hebrew too).
  const { signupUrl } = useLandingDoors(siteLanguage(language), { from: site ?? 'help', lang: language, ...(tool ? { tool } : {}) });
  if (signupUrl) {
    return (
      <a href={signupUrl} target="_blank" rel="noopener noreferrer" className="landing-header-cta help-cta" data-part="help-cta" data-cta="signup" data-visible="true">
        <span className="help-cta-label">{copy.signup}</span>
        <span className="help-cta-short" aria-hidden="true">
          {copy.signupShort}
        </span>
        <span className="sr-only"> {copy.newTab}</span>
      </a>
    );
  }
  return (
    <a href={`${localizedPath('/', siteLanguage(language))}#get-it`} className="landing-header-cta help-cta" data-part="help-cta" data-cta="signup" data-visible="true">
      {copy.request}
    </a>
  );
}

/** Links to the same page in each of its languages; the current one is marked, never a dead end (ux.md §4). */
export function LanguageSwitch({ languages, pathFor }: { languages: readonly HelpLanguage[]; pathFor: (language: HelpLanguage) => string }) {
  const current = useHelpLanguage();
  const copy = useHelpCopy();
  if (languages.length < 2) return null;
  return (
    <nav className="help-lang" aria-label={copy.langLabel}>
      <ul>
        {languages.map((language) => (
          <li key={language}>
            <a
              href={pathFor(language)}
              lang={language}
              hrefLang={language}
              aria-current={language === current ? 'page' : undefined}
              data-language={language}
            >
              <span aria-hidden="true">{LANGUAGE_NAMES[language].short}</span>
              <span className="sr-only">{LANGUAGE_NAMES[language].full}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The support address, isolated so it reads left to right inside Arabic and Hebrew. */
export function SupportLine() {
  const copy = useHelpCopy();
  return (
    <p className="help-support" data-part="help-support">
      {copy.contact}{' '}
      <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
        <bdi>{SUPPORT_EMAIL}</bdi>
      </a>
    </p>
  );
}

interface HelpLayoutProps {
  /** The languages this page exists in, for the switch. */
  languages: readonly HelpLanguage[];
  /** This page's address in `language`. */
  pathFor: (language: HelpLanguage) => string;
  /** MUT-693: the page type (and its cluster) a Create-an-account click is counted with; enums only, never a slug. */
  analytics: { page: HelpPageKind; cluster?: HelpCluster };
  /** MUT-2248: set on a tools, features or blog page, so its calls to action count with `from` = that kind. */
  site?: 'tool' | 'feature' | 'blog';
  /** MUT-2266: on a calculator's page, which one (the sign-up link carries it). */
  tool?: SiteTool;
  children: ReactNode;
}

/** The `help_page` values of the `landing_cta_clicked` contract. */
export type HelpPageKind = 'index' | 'explainer' | 'howto' | 'qa' | 'not_found';

/** MUT-2020, 2021, 2022: the sections beside Help (W4 final: Help, Tools, Features, Blog); Features only while a page ships. */
function sectionLinks(language: HelpLanguage): Array<{ path: string; label: string }> {
  const nav = SITE_COPY[language].nav;
  return [
    { path: '/tools', label: nav.tools },
    ...(liveFeatures().length > 0 ? [{ path: '/features', label: nav.features }] : []),
    { path: '/blog', label: nav.blog },
  ];
}

export function HelpLayout({ languages, pathFor, analytics, site, tool, children }: HelpLayoutProps) {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  const portalUrl = hostedPortalUrl();
  // Arabic writes «متابعة»; English and Hebrew write MTB3A
  const brandLanguage = language === 'ar' ? 'ar' : 'en';
  // The landing's legal pages have no Hebrew: a Hebrew footer links their Arabic pages
  const legal = (path: string) => localizedPath(path, siteLanguage(language));

  return (
    <div className="landing-page help-page" data-language={language} data-help-page={analytics.page} data-help-cluster={analytics.cluster} data-site-kind={site}>
      <a href="#main-content" className="landing-skip-link">
        {copy.skip}
      </a>
      <header className="landing-header help-header">
        <div className="landing-container landing-header-bar">
          <a href={homeHref(language)} className="landing-header-brand">
            <Wordmark name={<BrandName language={brandLanguage} />} markSize={BAR_MARK_SIZE} className="landing-wordmark" />
          </a>
          <div className="landing-header-actions help-header-actions">
            <a href={helpHref('/help', language)} className="help-header-link">
              {copy.help}
            </a>
            {sectionLinks(language).map((section) => (
              <a key={section.path} href={helpHref(section.path, language)} className="help-header-link help-header-section">
                {section.label}
              </a>
            ))}
            {portalUrl && (
              <a href={portalUrl} target="_blank" rel="noopener noreferrer" className="landing-header-signin help-signin">
                {copy.signIn} <span className="sr-only">{copy.newTab}</span>
              </a>
            )}
            <LanguageSwitch languages={languages} pathFor={pathFor} />
            <SignupButton site={site} tool={tool} />
          </div>
        </div>
      </header>
      <main id="main-content" className="help-main">
        <div className="landing-container help-container">
          {children}
          <SupportLine />
        </div>
      </main>
      <footer className="landing-footer">
        <div className="landing-container">
          <div className="landing-footer-content">
            <a className="landing-footer-brand" href={homeHref(language)}>
              {copy.footer.home}
            </a>
            <div className="landing-footer-links">
              <a href={helpHref('/help', language)}>{copy.help}</a>
              {sectionLinks(language).map((section) => (
                <a key={section.path} href={helpHref(section.path, language)}>
                  {section.label}
                </a>
              ))}
              <a href={legal('/privacy')}>{copy.footer.privacy}</a>
              <a href={legal('/terms')}>{copy.footer.terms}</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
