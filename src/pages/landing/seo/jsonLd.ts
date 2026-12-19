import { SITE_NAME, httpsOrigin } from './head.ts';
import { localizedPath, type SiteLanguage } from './languages.ts';

/**
 * MUT-693: structured data per page type, as plain objects for the head's `jsonLd` slot (MUT-691). Organization and
 * WebSite on the home page; BreadcrumbList on every help page; Article on explainers, Q and A pages and how-tos.
 * ADR-660 (MUT-2248, MUT-2262) amends the MUT-693 "never FAQPage/SoftwareApplication" rule: FAQPage only over the
 * answer blocks the page itself shows (`faq`, built from the same answers bank, MUT-2254); SoftwareApplication on the
 * home page, never with a rating or review, and with `offers` only when the page shows a price (none is prerendered
 * today, so none is emitted). Organization carries the store listings, the languages and the places served
 * (MUT-2256), each only when it is also on the site. Never HowTo (retired, research.md). Pure and dependency-free
 * (type imports only), so the prerender and `node --test` load it as is.
 */

/** What a page declares about itself; the registry carries it, `jsonLdFor` turns it into objects. */
export interface PageStructured {
  /** `home`: Organization and WebSite. `article`: Article. `index`: nothing of its own. Any kind: BreadcrumbList when there is a trail. */
  kind: 'home' | 'article' | 'index';
  /** Article headline (the page title without the site name). */
  headline?: string;
  /** YYYY-MM-DD. Omitted when the page has no recorded date. */
  datePublished?: string;
  /** YYYY-MM-DD. Only a page that cites a rule has one: its last review (MUT-698). */
  dateModified?: string;
  /** Breadcrumb names in the page's language, each with its root-language path; the last item is the page itself. */
  trail?: ReadonlyArray<{ name: string; path: string }>;
  /** MUT-2254: the answer blocks the page shows, question and answer text exactly as visible; FAQPage. */
  faq?: ReadonlyArray<{ q: string; a: string }>;
}

export interface JsonLdContext {
  origin: string;
  language: SiteLanguage;
  /** The page's root-language path (`/help/<slug>`). */
  path: string;
  /** The support address, the Organization's contact. */
  email: string;
  /** The store listing URLs (`config/store-links.json`, available ones only): Organization `sameAs` and the app's `installUrl`. */
  storeUrls?: readonly string[];
  /** Places with a verified entry (MUT-2256): `areaServed` next to `IL`. Empty until a place is listed. */
  places?: ReadonlyArray<{ name: string; type: 'City' | 'AdministrativeArea' }>;
}

const CONTEXT = 'https://schema.org';
const LOGO_PATH = '/apple-touch-icon.png';
const LANGUAGES = ['ar', 'he', 'en'] as const;
const COUNTRY = 'IL';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function organization(origin: string, email: string, storeUrls: readonly string[], places: NonNullable<JsonLdContext['places']>) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: SITE_NAME.en,
    alternateName: SITE_NAME.ar,
    url: `${origin}/`,
    logo: `${origin}${LOGO_PATH}`,
    email,
    ...(storeUrls.length > 0 ? { sameAs: [...storeUrls] } : {}),
    knowsLanguage: [...LANGUAGES],
    areaServed: [
      { '@type': 'Country', name: COUNTRY },
      ...places.map(({ name, type }) => ({ '@type': type, name })),
    ],
  };
}

/** The app, one entity for the phone apps and the web: no rating, no review (ADR-660). */
function softwareApplication(origin: string, storeUrls: readonly string[]) {
  return {
    '@type': ['MobileApplication', 'WebApplication'],
    '@id': `${origin}/#app`,
    name: SITE_NAME.en,
    alternateName: SITE_NAME.ar,
    url: `${origin}/`,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'iOS, Android, Web',
    inLanguage: [...LANGUAGES],
    ...(storeUrls.length > 0 ? { installUrl: storeUrls[0], sameAs: [...storeUrls] } : {}),
    publisher: { '@id': `${origin}/#organization` },
  };
}

/** The structured-data objects for one page in one language; throws on an invalid date or a trail under two items. */
export function jsonLdFor(structured: PageStructured | undefined, { origin, language, path, email, storeUrls = [], places = [] }: JsonLdContext): object[] {
  if (!structured) return [];
  const base = httpsOrigin(origin);
  const url = `${base}${localizedPath(path, language)}`;
  const blocks: object[] = [];

  if (structured.kind === 'home') {
    blocks.push({ '@context': CONTEXT, ...organization(base, email, storeUrls, places) });
    blocks.push({ '@context': CONTEXT, ...softwareApplication(base, storeUrls) });
    blocks.push({
      '@context': CONTEXT,
      '@type': 'WebSite',
      '@id': `${base}/#website`,
      name: SITE_NAME.en,
      alternateName: SITE_NAME.ar,
      url: `${base}/`,
      inLanguage: language,
      publisher: { '@id': `${base}/#organization` },
    });
  }

  if (structured.trail !== undefined) {
    if (structured.trail.length < 2) throw new Error(`${path}: a breadcrumb trail needs at least 2 items`);
    blocks.push({
      '@context': CONTEXT,
      '@type': 'BreadcrumbList',
      itemListElement: structured.trail.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: `${base}${localizedPath(item.path, language)}`,
      })),
    });
  }

  if (structured.faq !== undefined && structured.faq.length > 0) {
    blocks.push({
      '@context': CONTEXT,
      '@type': 'FAQPage',
      inLanguage: language,
      mainEntity: structured.faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    });
  }

  if (structured.kind === 'article') {
    if (!structured.headline?.trim()) throw new Error(`${path}: an Article needs a headline`);
    for (const [name, value] of [['datePublished', structured.datePublished], ['dateModified', structured.dateModified]] as const) {
      if (value !== undefined && !DATE.test(value)) throw new Error(`${path}: ${name} must be YYYY-MM-DD, got "${value}"`);
    }
    blocks.push({
      '@context': CONTEXT,
      '@type': 'Article',
      headline: structured.headline,
      inLanguage: language,
      url,
      mainEntityOfPage: url,
      ...(structured.datePublished ? { datePublished: structured.datePublished } : {}),
      ...(structured.dateModified ? { dateModified: structured.dateModified } : {}),
      author: { '@id': `${base}/#organization` },
      publisher: { '@type': 'Organization', '@id': `${base}/#organization`, name: SITE_NAME.en, url: `${base}/`, logo: `${base}${LOGO_PATH}` },
    });
  }
  return blocks;
}
