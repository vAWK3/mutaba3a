import type { ReactNode } from 'react';
import { useLanguage } from '../../../lib/i18n';
import { ANSWERS } from '../../../content/answers';
import { homeAnswers } from '../../../content/answers/homeGates';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { localizedPath } from '../seo/languages';
import { HELP_COPY } from '../help/copy';
import { HelpLanguageProvider } from '../help/HelpShell';
import { AnswerBlock } from './AnswerBlock';
import { AppCta } from './AppCta';
import { DueDateCalculator, VatCalculator } from './Calculators';
import { SITE_COPY } from './siteCopy';
import './site.css';

/**
 * MUT-2260 (MUT-2248, Basel's pick A + B): the home's pieces that come from the website's tools and answers: the VAT
 * calculator as the hero's visual, the tools band, the one quiet app action, and the answers after the features. The
 * home runs under the landing's language provider, so each piece wraps itself in the site's language context.
 */
function useSiteLanguage(): HelpLanguage {
  const { language } = useLanguage();
  return language === 'he' || language === 'en' ? language : 'ar';
}

function InSiteLanguage({ children }: { children: ReactNode }) {
  return <HelpLanguageProvider value={useSiteLanguage()}>{children}</HelpLanguageProvider>;
}

/** The hero's visual: the VAT calculator, live from the first paint (its first render is the fixed example). */
export function HomeCalculator() {
  const language = useSiteLanguage();
  return (
    <InSiteLanguage>
      <div className="home-calc" data-part="home-calculator">
        <h2 id="home-vat-title" className="home-calc-title">
          {SITE_COPY[language].tools.vat.title}
        </h2>
        <VatCalculator titleId="home-vat-title" />
      </div>
    </InSiteLanguage>
  );
}

/** The tools band: the due-date calculator and a link to every tool. */
export function HomeToolsBand() {
  const language = useSiteLanguage();
  const copy = SITE_COPY[language].tools;
  return (
    <InSiteLanguage>
      <section data-part="tools" id="tools" aria-labelledby="home-tools-title" className="landing-section home-tools">
        <div className="landing-container">
          <h2 id="home-tools-title" className="landing-section-headline">
            <a href={localizedPath('/tools', language)}>{copy.index}</a>
          </h2>
          <div className="home-calc">
            <h3 id="home-due-title" className="home-calc-title">
              {copy.due.title}
            </h3>
            <DueDateCalculator titleId="home-due-title" />
          </div>
        </div>
      </section>
    </InSiteLanguage>
  );
}

/** The one quiet app action, in the hero (`placement=home`). */
export function HomeAppAction() {
  return (
    <InSiteLanguage>
      <AppCta kind="home" placement="home" />
    </InSiteLanguage>
  );
}

/** The answers, after the features: every answer the bank builds that the page may say (`homeGates.ts`), in the page's language, one source for the page and its FAQPage. */
export function HomeAnswers({ starter, prices }: { starter: boolean; prices: boolean }) {
  const language = useSiteLanguage();
  const shown = homeAnswers(ANSWERS.built, { starter, prices });
  if (shown.length === 0) return null;
  return (
    <InSiteLanguage>
      <section data-part="answers" id="answers" aria-labelledby="home-answers-title" className="landing-section site-answers home-answers">
        <div className="landing-container">
          <h2 id="home-answers-title" className="landing-section-headline">
            {HELP_COPY[language].questions}
          </h2>
          {shown.map((answer) => (
            <AnswerBlock key={answer.id} answer={answer} language={language} />
          ))}
        </div>
      </section>
    </InSiteLanguage>
  );
}
