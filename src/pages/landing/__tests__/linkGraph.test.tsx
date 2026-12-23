import { describe, expect, it } from 'vitest';
import { renderWebsitePage } from '../../../entry-web-server';
import { ANSWERS } from '../../../content/answers';
import { splitLanguage, type SiteLanguage } from '../seo/languages';
import { localizedPath } from '../seo/languages';
import { sitePages } from '../seo/pages';
import { siteSeoPages } from '../site/siteSeo';

/**
 * MUT-2264: the prerendered link graph. From a language's home, every page the registry lists in that language is
 * reachable in at most three clicks (a click = an internal link in the page's own HTML), so no page is an orphan.
 */
const MAX_CLICKS = 3;

const hrefsOf = (html: string): string[] => [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));

function internal(href: string): string | null {
  if (!href.startsWith('/') || href.startsWith('//')) return null;
  const path = href.split('#')[0].split('?')[0];
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path || null;
}

/** A link's own spelling of a path: no trailing slash, as `internal` reads it (the home of a language is `/he`, not `/he/`). */
const trimmed = (path: string) => (path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path);

const pages = sitePages({ termsVersions: [], site: siteSeoPages({ answers: ANSWERS }), answers: ANSWERS });

function reach(language: SiteLanguage): Map<string, number> {
  const home = trimmed(localizedPath('/', language));
  const depth = new Map<string, number>([[home, 0]]);
  let frontier = [home];
  for (let clicks = 1; clicks <= MAX_CLICKS; clicks += 1) {
    const next: string[] = [];
    for (const path of frontier) {
      for (const href of hrefsOf(renderWebsitePage(path))) {
        const target = internal(href);
        if (target && !depth.has(target)) {
          depth.set(target, clicks);
          next.push(target);
        }
      }
    }
    frontier = next;
  }
  return depth;
}

describe('prerendered link graph (MUT-2264)', () => {
  for (const language of ['ar', 'en', 'he'] as const) {
    it(`every ${language} page in the sitemap is within ${MAX_CLICKS} clicks of the home`, () => {
      const depth = reach(language);
      const orphans = pages
        .filter((page) => page.inSitemap && page.languages.includes(language))
        .map((page) => trimmed(localizedPath(page.path, language)))
        .filter((path) => !depth.has(path));
      expect(orphans).toEqual([]);
    });
  }

  it('the tools, features and blog indexes link back to the home, in each language', () => {
    for (const language of ['ar', 'en', 'he'] as const) {
      for (const path of ['/tools', '/features', '/blog']) {
        expect(hrefsOf(renderWebsitePage(localizedPath(path, language))).map(internal)).toContain(trimmed(localizedPath('/', language)));
      }
    }
  });

  it('no link on any page points at a page that does not exist: a Hebrew page never links /he/privacy or /he/terms', () => {
    const exists = new Set(pages.flatMap((page) => page.languages.map((language) => trimmed(localizedPath(page.path, language)))));
    for (const path of ['/he/', '/he/tools', '/he/features', '/he/blog', '/', '/en/']) {
      const html = renderWebsitePage(path);
      const legal = hrefsOf(html).map(internal).filter((href): href is string => href !== null && /\/(privacy|terms)$/.test(href));
      for (const href of legal) expect(exists.has(href), `${path} links ${href}`).toBe(true);
    }
  });

  it('a language path resolves to its own language', () => {
    expect(splitLanguage('/en/tools').language).toBe('en');
  });
});
