import { useState, type ReactNode } from 'react';
import { HELP } from '../../../content/help';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { useDocumentTitle } from '../../../hooks/useDocumentTitle';
import { captureLandingEvent, useLandingAnalytics } from '../analytics/landingAnalytics';
import { SITE_NAME } from '../seo/head';
import { HELP_LANGUAGES } from '../seo/languages';
import { HELP_COPY, formatHelpDate } from '../help/copy';
import { HelpNotFound } from '../help/HelpArticlePage';
import { HelpLayout, helpHref } from '../help/HelpLayout';
import { useHelpLanguage } from '../help/HelpShell';
import './site.css';
import { AnswersSection } from './AnswerBlock';
import { AppCta } from './AppCta';
import type { SiteKind } from './appCtaLogic';
import { DueDateCalculator, VatCalculator } from './Calculators';
import { FEATURES, TOOL_EVENT_NAME, TOOL_SLUGS, liveFeatures, publishedPosts, type PostContent, type ToolSlug } from './siteContent';
import { SITE_COPY } from './siteCopy';

/**
 * MUT-2020, 2021, 2022 (epic MUT-2005, W4 final): the tools, features and blog pages, siblings of the help centre
 * (layout A frame: same header, language switch, reading column and footer). Real HTML for the prerender, so every
 * page reads with JavaScript off. Each page counts its own view (`landing_page_viewed`) once counting has started.
 */

type PageKind = 'tools_index' | 'tool' | 'features_index' | 'feature' | 'blog_index' | 'post';

function usePageView(kind: PageKind, extra?: () => void) {
  useLandingAnalytics(() => {
    captureLandingEvent('landing_page_viewed', { page_kind: kind });
    extra?.();
  });
}

const t = (text: Readonly<Record<HelpLanguage, string>>, language: HelpLanguage) => text[language];

const toolCopy = (slug: ToolSlug, language: HelpLanguage) => (slug === 'vat-calculator' ? SITE_COPY[language].tools.vat : SITE_COPY[language].tools.due);

function Crumbs({ section, path, page }: { section: string; path: string; page?: string }) {
  const language = useHelpLanguage();
  const copy = HELP_COPY[language];
  return (
    <nav aria-label={copy.breadcrumb} className="help-crumbs-nav">
      <ol className="help-crumbs">
        <li>{page ? <a href={helpHref(path, language)}>{section}</a> : section}</li>
        {page && <li>{page}</li>}
      </ol>
    </nav>
  );
}

function Row({ href, name, line, tag }: { href: string; name: string; line?: string; tag?: string }) {
  return (
    <li className="site-row">
      <a href={href}>
        <span className="site-row-name">{name}</span>
        {line && <span className="site-row-line">{line}</span>}
      </a>
      {tag && <span className="help-type-tag">{tag}</span>}
    </li>
  );
}

function Frame({ path, kind, page, tool, children }: { path: string; kind: Exclude<SiteKind, 'home'>; page: 'index' | 'explainer'; tool?: 'vat' | 'due_date'; children: ReactNode }) {
  return (
    <HelpLayout languages={HELP_LANGUAGES} pathFor={(other) => helpHref(path, other)} analytics={{ page }} site={kind} {...(tool ? { tool } : {})}>
      {children}
    </HelpLayout>
  );
}

/* ----------------------------------------------------------------- tools */

export function ToolsIndexPage() {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].tools;
  useDocumentTitle(`${copy.index} · ${SITE_NAME[language]}`);
  usePageView('tools_index');
  return (
    <Frame path="/tools" kind="tool" page="index">
      <h1 className="help-title">{copy.index}</h1>
      <ul className="site-list">
        {TOOL_SLUGS.map((slug) => (
          <Row key={slug} href={helpHref(`/tools/${slug}`, language)} name={toolCopy(slug, language).title} line={toolCopy(slug, language).line} />
        ))}
      </ul>
      <AnswersSection path="/tools" />
    </Frame>
  );
}

export function ToolBody({ slug }: { slug: ToolSlug }) {
  return slug === 'vat-calculator' ? <VatCalculator /> : <DueDateCalculator />;
}

function HowItCounts({ slug }: { slug: ToolSlug }) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].tools;
  return (
    <section className="site-how">
      <h2>{copy.how}</h2>
      <p>{slug === 'vat-calculator' ? copy.vatHow : copy.eomHow}</p>
    </section>
  );
}

export function ToolPage({ slug }: { slug: string }) {
  const language = useHelpLanguage();
  const known = TOOL_SLUGS.find((each) => each === slug);
  if (!known) return <HelpNotFound />;
  return <Tool slug={known} language={language} />;
}

function Tool({ slug, language }: { slug: ToolSlug; language: HelpLanguage }) {
  const copy = SITE_COPY[language].tools;
  const tool = toolCopy(slug, language);
  useDocumentTitle(`${tool.title} · ${SITE_NAME[language]}`);
  usePageView('tool', () => captureLandingEvent('landing_tool_viewed', { tool: TOOL_EVENT_NAME[slug] }));
  const others = TOOL_SLUGS.filter((each) => each !== slug);
  const feature = liveFeatures().find((each) => each.slug === 'issue-documents');
  return (
    <Frame path={`/tools/${slug}`} kind="tool" page="explainer" tool={TOOL_EVENT_NAME[slug]}>
      <Crumbs section={copy.index} path="/tools" page={tool.title} />
      <article className="site-article">
        <h1 id="site-calc-title" className="help-title">
          {tool.title}
        </h1>
        <p className="help-lead">{tool.line}</p>
        <ToolBody slug={slug} />
        <AppCta kind="tool" placement="tool_result" tool={TOOL_EVENT_NAME[slug]} />
        <HowItCounts slug={slug} />
        <AnswersSection path={`/tools/${slug}`} />
        <aside className="site-related" aria-labelledby="site-related-title">
          <h2 id="site-related-title">{SITE_COPY[language].features.related}</h2>
          <ul className="site-list">
            {others.map((other) => (
              <Row key={other} href={helpHref(`/tools/${other}`, language)} name={toolCopy(other, language).title} />
            ))}
            {feature && <Row href={helpHref(`/features/${feature.slug}`, language)} name={copy.issueWithDue} />}
          </ul>
        </aside>
      </article>
    </Frame>
  );
}

/* -------------------------------------------------------------- features */

export function FeaturesIndexPage() {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].features;
  useDocumentTitle(`${copy.index} · ${SITE_NAME[language]}`);
  usePageView('features_index');
  return (
    <Frame path="/features" kind="feature" page="index">
      <h1 className="help-title">{copy.index}</h1>
      <p className="help-lead">{copy.lead}</p>
      <ul className="site-list">
        {liveFeatures().map((feature) => (
          <Row key={feature.slug} href={helpHref(`/features/${feature.slug}`, language)} name={t(feature.title, language)} line={t(feature.line, language)} />
        ))}
      </ul>
      <AnswersSection path="/features" />
    </Frame>
  );
}

export function FeaturePage({ slug }: { slug: string }) {
  const language = useHelpLanguage();
  const feature = liveFeatures().find((each) => each.slug === slug);
  if (!feature) return <HelpNotFound />;
  return <Feature feature={feature} language={language} />;
}

function Feature({ feature, language }: { feature: (typeof FEATURES)[number]; language: HelpLanguage }) {
  const copy = SITE_COPY[language].features;
  useDocumentTitle(`${t(feature.title, language)} · ${SITE_NAME[language]}`);
  usePageView('feature');
  const help = feature.help ? HELP.page(feature.help) : undefined;
  const helpHere = help && help.languages.includes(language) ? help : undefined;
  return (
    <Frame path={`/features/${feature.slug}`} kind="feature" page="explainer">
      <Crumbs section={copy.index} path="/features" page={t(feature.title, language)} />
      <article className="site-article">
        <h1 className="help-title">{t(feature.title, language)}</h1>
        <p className="help-lead">{t(feature.line, language)}</p>
        <h2>{copy.how}</h2>
        <ol className="site-steps">
          {feature.steps[language].map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="site-note">{copy.worksOn}</p>
        <AnswersSection path={`/features/${feature.slug}`} />
        {helpHere && (
          <aside className="site-related" aria-labelledby="site-related-title">
            <h2 id="site-related-title">{copy.related}</h2>
            <ul className="site-list">
              <Row href={helpHref(`/help/${helpHere.slug}`, language)} name={t(helpHere.title as Record<HelpLanguage, string>, language)} />
            </ul>
          </aside>
        )}
        <AppCta kind="feature" placement="page_end" />
      </article>
    </Frame>
  );
}

/* ------------------------------------------------------------------ blog */

type Filter = 'all' | 'tool' | 'feature' | 'post';

/** One searchable list (W4 final C): tools, features and articles, a kind tag on each row, filtered in the browser. */
export function BlogIndexPage({ posts = publishedPosts() }: { posts?: readonly PostContent[] }) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].blog;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  useDocumentTitle(`${copy.index} · ${SITE_NAME[language]}`);
  usePageView('blog_index');
  const rows = [
    ...TOOL_SLUGS.map((slug) => ({ kind: 'tool' as const, href: `/tools/${slug}`, name: SITE_COPY[language].tools[slug === 'vat-calculator' ? 'vat' : 'due'].question })),
    ...liveFeatures().map((feature) => ({ kind: 'feature' as const, href: `/features/${feature.slug}`, name: t(feature.title, language) })),
    ...posts.map((post) => ({ kind: 'post' as const, href: `/blog/${post.slug}`, name: t(post.title, language) })),
  ];
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((row) => (filter === 'all' || row.kind === filter) && (needle === '' || row.name.toLowerCase().includes(needle)));
  const filters: Array<[Filter, string]> = [
    ['all', copy.all],
    ['tool', SITE_COPY[language].tools.index],
    ['feature', SITE_COPY[language].features.index],
    ['post', copy.answers],
  ];
  return (
    <Frame path="/blog" kind="blog" page="index">
      <h1 className="help-title">{copy.index}</h1>
      <p className="help-lead">{copy.lead}</p>
      <div className="site-filter">
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
        <div role="group" aria-label={copy.index}>
          {filters.map(([value, label]) => (
            <button key={value} type="button" className="site-chip" aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <ul className="site-list">
        {shown.map((row) => (
          <Row key={row.href} href={helpHref(row.href, language)} name={row.name} tag={copy.kinds[row.kind]} />
        ))}
      </ul>
      {(filter === 'post' || posts.length === 0) && posts.length === 0 && <p className="site-note">{copy.none}</p>}
      {shown.length === 0 && posts.length > 0 && <p className="site-note">{copy.noMatch}</p>}
    </Frame>
  );
}

export function BlogPostPage({ slug }: { slug: string }) {
  const language = useHelpLanguage();
  const post = publishedPosts().find((each) => each.slug === slug);
  if (!post || !post.reviewer || !post.lastReviewedOn) return <HelpNotFound />;
  return <Post post={post} reviewer={post.reviewer} reviewed={post.lastReviewedOn} language={language} />;
}

function Post({ post, reviewer, reviewed, language }: { post: PostContent; reviewer: NonNullable<PostContent['reviewer']>; reviewed: string; language: HelpLanguage }) {
  const copy = SITE_COPY[language].blog;
  useDocumentTitle(`${t(post.title, language)} · ${SITE_NAME[language]}`);
  usePageView('post');
  return (
    <Frame path={`/blog/${post.slug}`} kind="blog" page="explainer">
      <Crumbs section={copy.index} path="/blog" page={t(post.title, language)} />
      <article className="site-article">
        <h1 id="site-calc-title" className="help-title">
          {t(post.title, language)}
        </h1>
        <p className="site-byline" data-part="site-byline">
          {copy.published} <time dateTime={post.publishedOn}>{formatHelpDate(post.publishedOn, language)}</time> · {copy.reviewedBy} {reviewer.name},{' '}
          {t(reviewer.role, language)} · {copy.lastReviewed} <time dateTime={reviewed}>{formatHelpDate(reviewed, language)}</time>
        </p>
        <p className="help-lead">{t(post.lead, language)}</p>
        {post.tool && <ToolBody slug={post.tool} />}
        <AppCta kind="blog" placement="page_end" />
      </article>
    </Frame>
  );
}
