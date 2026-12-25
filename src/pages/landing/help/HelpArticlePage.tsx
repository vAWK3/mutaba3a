import { HELP } from '../../../content/help';
import type { HelpBlock, HelpHowTo, HelpLanguage, HelpPage, HelpSource, HelpText } from '../../../content/help/types.ts';
import { useDocumentTitle } from '../../../hooks/useDocumentTitle';
import { useLandingAnalytics } from '../analytics/landingAnalytics';
import { SITE_NAME } from '../seo/head';
import { HELP_COPY, LANGUAGE_NAMES, fill, formatHelpDate } from './copy';
import { HelpLayout, helpHref } from './HelpLayout';
import { HelpScene } from './HelpScene';
import { GuideScene } from './GuideScene';
import { useHelpCopy, useHelpLanguage } from './HelpShell';

/**
 * MUT-692, layout A: one page per search, with a topic rail. `/help/<slug>` in the URL's language is the page's
 * explainer or Q and A template; a page that lacks the language is a small noindex page offering Arabic or English
 * (no redirect); an unknown slug is the help 404 (on the live site Netlify answers it from the static 404 first).
 */
export function HelpArticlePage({ slug }: { slug: string }) {
  const language = useHelpLanguage();
  const page = HELP.page(slug);
  if (!page) return <HelpNotFound />;
  if (!page.languages.includes(language)) return <NotInLanguage page={page} />;
  return <Article page={page} language={language} />;
}

const t = (text: HelpText, language: HelpLanguage) => text[language] ?? text.ar;
const inLanguage = (text: Partial<Record<HelpLanguage, string>>, language: HelpLanguage) => text[language] ?? text.he ?? text.ar ?? text.en ?? '';

function Article({ page, language }: { page: HelpPage; language: HelpLanguage }) {
  const copy = HELP_COPY[language];
  useDocumentTitle(`${t(page.title, language)} · ${SITE_NAME[language]}`);
  useLandingAnalytics();
  const reviewed = page.citesRule ? HELP.lastReviewed(page) : null;
  // MUT-2272: a name only from a review desk approval (its consented name and title), never the word "accountant".
  const byline = page.citesRule ? HELP.byline(page) : null;
  const who = byline ? [inLanguage(byline.name, language), byline.title ? inLanguage(byline.title, language) : ''].filter(Boolean).join(copy.nameTitleSep) : '';
  const topic = HELP.topics(language).find((each) => each.cluster === page.cluster)?.pages ?? [];
  const rail = [...topic, ...HELP.related(page, language).filter((other) => !topic.includes(other))];

  return (
    <HelpLayout languages={page.languages} pathFor={(other) => helpHref(`/help/${page.slug}`, other)} analytics={{ page: page.type, cluster: page.cluster }}>
      <nav aria-label={copy.breadcrumb} className="help-crumbs-nav">
        <ol className="help-crumbs">
          <li>
            <a href={helpHref('/help', language)}>{copy.helpCentre}</a>
          </li>
          <li>{copy.clusters[page.cluster]}</li>
        </ol>
      </nav>
      <div className="help-article-grid">
        <article className="help-article" data-type={page.type} aria-labelledby="help-page-title">
          <header className="help-article-head">
            <div>
              <h1 id="help-page-title" className="help-title">
                {t(page.title, language)}
              </h1>
              <p className="help-lead">{t(page.lead, language)}</p>
            </div>
            {page.howto?.hero && <GuideScene name={page.howto.hero} size={160} className="help-article-art" />}
            {page.type === 'explainer' && <HelpScene scene={{ kind: 'explainer', cluster: page.cluster }} size={160} className="help-article-art" />}
          </header>

          {page.howto && <HowTo howto={page.howto} />}

          {page.blocks.map((block, i) => (
            <Block key={i} block={block} sources={page.sources} />
          ))}

          {page.qa && (
            <div className="help-qa">
              {page.qa.map((item, i) => (
                <section key={i} className="help-qa-item" aria-labelledby={`q${i + 1}`}>
                  <h2 id={`q${i + 1}`}>{t(item.q, language)}</h2>
                  <p>{t(item.a, language)}</p>
                </section>
              ))}
            </div>
          )}

          {(reviewed || page.sources.length > 0) && (
            <footer className="help-meta" data-part="help-meta">
              {reviewed && (
                <p data-part="help-reviewed">
                  {byline && who ? (
                    <time dateTime={byline.date}>{fill(copy.reviewedBy, { who, date: formatHelpDate(byline.date, language) })}</time>
                  ) : (
                    <time dateTime={reviewed}>{fill(copy.reviewed, { date: formatHelpDate(reviewed, language) })}</time>
                  )}
                </p>
              )}
              {page.sources.length > 0 && (
                <p data-part="help-sources">
                  {copy.source}:{' '}
                  {page.sources.map((source, i) => (
                    <span key={source.url}>
                      {i > 0 && ' · '}
                      <SourceLink source={source} />
                    </span>
                  ))}
                </p>
              )}
              {page.citesRule && <p>{copy.prevails}</p>}
            </footer>
          )}
        </article>

        {rail.length > 1 && (
          <aside className="help-rail" aria-labelledby="help-rail-title">
            <h2 id="help-rail-title" className="help-rail-title">
              {copy.inTopic}
            </h2>
            <ul>
              {rail.map((other) => (
                <li key={other.slug}>
                  <a href={helpHref(`/help/${other.slug}`, language)} aria-current={other.slug === page.slug ? 'page' : undefined}>
                    {t(other.title, language)}
                  </a>
                  <span className="help-type-tag">{copy.types[other.type]}</span>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </HelpLayout>
  );
}

/** MUT-678: a guide's ordered steps with their art, the note, and what to do when stuck. */
function HowTo({ howto }: { howto: HelpHowTo }) {
  const language = useHelpLanguage();
  const copy = useHelpCopy();
  return (
    <div className="help-howto" data-part="help-howto">
      {howto.availability === 'on-request' && (
        <p className="help-note" role="note" data-part="help-on-request">
          {copy.onRequest}
        </p>
      )}
      <ol className="help-steps">
        {howto.steps.map((step, i) => (
          <li key={i} className="help-step">
            {step.scene && <GuideScene name={step.scene} size={96} className="help-step-art" />}
            <p>{t(step.text, language)}</p>
          </li>
        ))}
      </ol>
      {howto.note && <p className="help-note" role="note">{t(howto.note, language)}</p>}
      {howto.ifStuck && <p data-part="help-if-stuck">{t(howto.ifStuck, language)}</p>}
    </div>
  );
}

function SourceLink({ source }: { source: HelpSource }) {
  const language = useHelpLanguage();
  const copy = useHelpCopy();
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="help-source">
      {t(source.label, language)}
      <span className="sr-only"> {copy.newTab}</span>
    </a>
  );
}

function Block({ block, sources }: { block: HelpBlock; sources: readonly HelpSource[] }) {
  const language = useHelpLanguage();
  const copy = useHelpCopy();
  switch (block.kind) {
    case 'h2':
      return <h2>{t(block.text, language)}</h2>;
    case 'p':
      return <p>{t(block.text, language)}</p>;
    case 'note':
      return (
        <p className="help-note" role="note">
          {t(block.text, language)}
        </p>
      );
    case 'list': {
      const items = block.items.map((item, i) => <li key={i}>{t(item, language)}</li>);
      return block.ordered ? <ol className="help-list">{items}</ol> : <ul className="help-list">{items}</ul>;
    }
    case 'dated-rule': {
      const source = sources.find((each) => each.url === block.source);
      return (
        <aside className="help-rule" role="note" data-part="help-rule">
          <p className="help-rule-as-of">
            <time dateTime={block.asOf}>{fill(copy.asOf, { date: formatHelpDate(block.asOf, language) })}</time>
          </p>
          <p className="help-rule-text">{t(block.text, language)}</p>
          <p className="help-rule-prevails">
            {copy.prevails}
            {source && (
              <>
                {' '}
                <SourceLink source={source} />
              </>
            )}
          </p>
        </aside>
      );
    }
  }
}

/** `/he/help/<page>` for a page without Hebrew (ux.md §4): noindex (its prerendered head), two links, no redirect. */
function NotInLanguage({ page }: { page: HelpPage }) {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  const heading = copy.notInLanguage ?? copy.notFound;
  useDocumentTitle(`${heading} · ${SITE_NAME[language]}`);
  useLandingAnalytics();
  return (
    <HelpLayout languages={page.languages} pathFor={(other) => helpHref(`/help/${page.slug}`, other)} analytics={{ page: 'not_found' }}>
      <section className="help-elsewhere" data-part="help-not-in-language">
        <h1 className="help-title">{heading}</h1>
        <p lang="ar" dir="rtl" className="help-lead">
          {page.title.ar}
        </p>
        <p className="help-elsewhere-actions">
          {page.languages.map((other) => (
            <a key={other} href={helpHref(`/help/${page.slug}`, other)} lang={other} hrefLang={other} className="help-button">
              {LANGUAGE_NAMES[other].full}
            </a>
          ))}
        </p>
      </section>
    </HelpLayout>
  );
}

/** The help 404 in the URL's language: one way out (ux.md §4). The static 404 pages say the same on the live site. */
export function HelpNotFound() {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  useDocumentTitle(`${copy.notFound} · ${SITE_NAME[language]}`);
  useLandingAnalytics();
  const languages = HELP.languages.length > 0 ? HELP.languages : (['ar', 'en'] as const);
  return (
    <HelpLayout languages={languages} pathFor={(other) => helpHref('/help', other)} analytics={{ page: 'not_found' }}>
      <section className="help-elsewhere" data-part="help-not-found">
        <HelpScene scene={{ kind: 'not-found' }} size={160} />
        <h1 className="help-title">{copy.notFound}</h1>
        <p className="help-elsewhere-actions">
          <a href={helpHref('/help', language)} className="help-button">
            {copy.toHelp}
          </a>
        </p>
      </section>
    </HelpLayout>
  );
}
