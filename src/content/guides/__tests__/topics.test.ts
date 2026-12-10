import { describe, expect, it } from 'vitest';
import type { Guide } from '../types';
import { normaliseForSearch, resultsBucket, searchGuides, topicsFor } from '../topics';

const guide = (id: string, over: Partial<Guide> = {}): Guide => ({
  id,
  surfaces: ['portal', 'web'],
  title: { ar: `عنوان ${id}`, en: `Title ${id}` },
  lead: { ar: 'مقدمة', en: 'A lead' },
  hero: 'h',
  steps: [{ text: { ar: 'خ', en: 's' }, scene: 'x' }],
  ...over,
});

const GATES = { invoicing: true };
const guides = [
  guide('issue-first-invoice', { features: ['income', 'documents'], title: { ar: 'أصدر أول فاتورة', en: 'Issue your first invoice', he: 'הפיקו חשבונית' }, lead: { ar: 'أنشئ فاتورة', en: 'Make an invoice', he: 'חשבונית' } }),
  guide('receipts-by-email', { features: ['expenses'] }),
  guide('scan-a-receipt', { features: ['expenses'], surfaces: ['phone', 'web'] }),
  guide('no-features'),
];

describe('topicsFor', () => {
  it('lists the guides tagged with the feature, for the surface, by id', () => {
    expect(topicsFor(guides, 'expenses', 'portal', GATES).map((g) => g.id)).toEqual(['receipts-by-email']);
    expect(topicsFor(guides, 'expenses', 'phone', GATES).map((g) => g.id)).toEqual(['scan-a-receipt']);
  });

  it('is empty for a feature no guide names', () => {
    expect(topicsFor(guides, 'customers', 'portal', GATES)).toEqual([]);
  });

  it('hides the issuing guides where invoicing is off', () => {
    expect(topicsFor(guides, 'income', 'portal', GATES)).toHaveLength(1);
    expect(topicsFor(guides, 'income', 'portal', { invoicing: false })).toEqual([]);
  });
});

describe('searchGuides', () => {
  it('finds by title or lead in the current language', () => {
    expect(searchGuides(guides, 'invoice', 'en', 'portal', GATES).map((g) => g.id)).toEqual(['issue-first-invoice']);
    expect(searchGuides(guides, 'فاتورة', 'ar', 'portal', GATES).map((g) => g.id)).toEqual(['issue-first-invoice']);
    expect(searchGuides(guides, 'חשבונית', 'he', 'portal', GATES).map((g) => g.id)).toEqual(['issue-first-invoice']);
  });

  it('falls back to English where a guide has no Hebrew', () => {
    expect(searchGuides(guides, 'receipt', 'he', 'portal', GATES).map((g) => g.id)).toEqual(['receipts-by-email']);
  });

  it('matches every word, ignores case, alef forms, marks and final letters', () => {
    expect(searchGuides(guides, 'ISSUE invoice', 'en', 'portal', GATES)).toHaveLength(1);
    expect(searchGuides(guides, 'issue receipt', 'en', 'portal', GATES)).toEqual([]);
    expect(searchGuides(guides, 'اصدر', 'ar', 'portal', GATES)).toHaveLength(1);
    expect(normaliseForSearch('فَاتُورَة')).toBe(normaliseForSearch('فاتوره'));
    expect(normaliseForSearch('מ')).toBe(normaliseForSearch('ם'));
  });

  it('searches only this surface and respects the invoicing gate; a blank query finds nothing', () => {
    expect(searchGuides(guides, 'title', 'en', 'portal', GATES).map((g) => g.id)).toEqual(['no-features', 'receipts-by-email']);
    expect(searchGuides(guides, 'invoice', 'en', 'portal', { invoicing: false })).toEqual([]);
    expect(searchGuides(guides, '   ', 'en', 'portal', GATES)).toEqual([]);
  });
});

describe('resultsBucket', () => {
  it('buckets the count, never the words', () => {
    expect([0, 1, 2, 5, 6, 40].map(resultsBucket)).toEqual(['none', 'one', 'few', 'few', 'many', 'many']);
  });
});

describe('HELP_FEATURES', () => {
  it('holds every page the empty-page row names (MUT-1432 shares the table)', async () => {
    const { HELP_FEATURES } = await import('../features');
    const { EMPTY_GUIDE_PAGES } = await import('../../../hosted/components/emptyGuide/pageGuides');
    for (const page of EMPTY_GUIDE_PAGES) expect(HELP_FEATURES).toContain(page);
  });
});
