import { HELP } from '../../../content/help';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { useDocumentTitle } from '../../../hooks/useDocumentTitle';
import { useLandingAnalytics } from '../analytics/landingAnalytics';
import { SITE_NAME } from '../seo/head';
import { HELP_COPY, LANGUAGE_NAMES } from './copy';
import { HelpLayout, helpHref } from './HelpLayout';
import { HelpScene } from './HelpScene';
import { useHelpLanguage } from './HelpShell';

/**
 * MUT-692, layout A: the help index. One card per topic with a page in this language (art 120×96, the topic, its
 * pages with a quiet type tag); no cluster pages. The Hebrew index names the topics that exist only in Arabic and
 * English in one line (ux.md §4).
 */
export function HelpIndexPage() {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  useDocumentTitle(`${copy.helpCentre} · ${SITE_NAME[language]}`);
  useLandingAnalytics();
  const topics = HELP.topics(language);
  const elsewhere = HELP.topicsWithout(language);
  const others = (['ar', 'en'] as const).filter((other) => other !== language);

  return (
    <HelpLayout languages={HELP.languages} pathFor={(other: HelpLanguage) => helpHref('/help', other)} analytics={{ page: 'index' }}>
      <h1 className="help-title">{copy.helpCentre}</h1>
      <div className="help-grid">
        {topics.map(({ cluster, pages }) => (
          <section key={cluster} className="help-card" aria-labelledby={`topic-${cluster}`} data-cluster={cluster}>
            <HelpScene scene={{ kind: 'cluster', cluster }} size={120} className="help-card-art" />
            <h2 id={`topic-${cluster}`} className="help-card-title">
              {copy.clusters[cluster]}
            </h2>
            <ul className="help-card-pages">
              {pages.map((page) => (
                <li key={page.slug}>
                  <a href={helpHref(`/help/${page.slug}`, language)}>{page.title[language]}</a>
                  <span className="help-type-tag">{copy.types[page.type]}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {elsewhere.length > 0 && copy.alsoIn && (
        <p className="help-also-in" data-part="help-also-in">
          {copy.alsoIn}{' '}
          {others.map((other, i) => (
            <span key={other}>
              {i > 0 && ' · '}
              <a href={helpHref('/help', other)} lang={other} hrefLang={other}>
                {LANGUAGE_NAMES[other].full}
              </a>
            </span>
          ))}
        </p>
      )}
    </HelpLayout>
  );
}
