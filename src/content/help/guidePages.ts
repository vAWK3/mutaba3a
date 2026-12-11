import { parseGuide, type Guide, type LocalizedText } from '../guides/guideSchema.ts';
import { SOURCE_HOSTS } from './helpPageSchema.ts';
import type { HelpCluster, HelpLanguage, HelpPage, HelpSource, HelpText } from './types.ts';

/**
 * MUT-678 (plans 1, 2): the website's how-to pages are the guide files in `src/content/guides` (one source, no copy),
 * the ones whose `surfaces` include "web". This turns one into a `HelpPage` of type `howto`, the slug being the guide id,
 * so the catalog, the registry, the sitemap and the prerender treat it like any other page. Pure and dependency-free.
 *
 * A web guide needs a topic here: adding one without it is a problem the content test and the build report, never a
 * page in the wrong cluster.
 */
export const GUIDE_CLUSTERS: Readonly<Record<string, HelpCluster>> = {
  'tax-authority': 'allocation',
  'issue-first-invoice': 'documents',
  'accountant-access': 'receipts',
  // MUT-672: the guides promoted from the drafts. The three topics are the help centre's only ones; each guide sits with the closest.
  'record-income-and-expenses': 'receipts',
  'scan-a-receipt': 'receipts',
  'share-a-bank-text': 'receipts',
  'receipts-by-email': 'receipts',
  'books-check-after-upload': 'receipts',
  'see-where-your-money-went': 'receipts',
  'add-a-co-owner': 'receipts',
  'create-your-account-on-the-phone': 'receipts',
  'owed-and-payments': 'documents',
  'convert-between-currencies': 'documents',
  'see-what-you-kept': 'documents',
  'invoices-issued-elsewhere': 'documents',
  'connect-claude': 'documents',
  // MUT-1523, MUT-1524, MUT-1455 (epic MUT-672).
  'attach-a-receipt-on-the-portal': 'receipts',
  'use-mtb3a-on-the-web': 'receipts',
  'add-a-client-and-read-a-statement': 'documents',
  'record-and-pay-a-bill': 'receipts',
};

export type GuidePageResult = { ok: true; page: HelpPage | null } | { ok: false; problems: string[] };

const text = (value: LocalizedText): HelpText => ({ ar: value.ar, en: value.en, ...(value.he !== undefined ? { he: value.he } : {}) });

/** The guide's languages: Arabic and English, and Hebrew when its texts have it (the schema makes that all or nothing). */
function languagesOf(guide: Guide): HelpLanguage[] {
  return guide.title.he !== undefined ? ['ar', 'en', 'he'] : ['ar', 'en'];
}

function sourceOf(guide: Guide): HelpSource[] {
  if (!guide.source) return [];
  const host = new URL(guide.source.url).hostname;
  const authority = SOURCE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? 'tax-authority' : 'other';
  return [{ url: guide.source.url, label: text(guide.source.label), authority }];
}

/** `null` page for a guide that is not for the website; problems for an invalid file or a guide with no topic. */
export function guideToHelpPage(raw: unknown, fileId: string): GuidePageResult {
  const parsed = parseGuide(raw, fileId);
  if (!parsed.ok) return parsed;
  const guide = parsed.guide;
  if (!guide.surfaces.includes('web')) return { ok: true, page: null };
  const cluster = GUIDE_CLUSTERS[guide.id];
  if (!cluster) return { ok: false, problems: [`no help topic for the web guide "${guide.id}": add it to GUIDE_CLUSTERS in src/content/help/guidePages.ts`] };
  return {
    ok: true,
    page: {
      slug: guide.id,
      type: 'howto',
      cluster,
      status: 'published',
      languages: languagesOf(guide),
      title: text(guide.title),
      description: text(guide.lead),
      lead: text(guide.lead),
      blocks: [],
      sources: sourceOf(guide),
      citesRule: false,
      related: [],
      howto: {
        hero: guide.hero,
        steps: guide.steps.map((step) => ({ text: text(step.text), scene: step.scene })),
        ...(guide.note ? { note: text(guide.note) } : {}),
        ...(guide.ifStuck ? { ifStuck: text(guide.ifStuck) } : {}),
        ...(guide.availability ? { availability: guide.availability } : {}),
      },
    },
  };
}
