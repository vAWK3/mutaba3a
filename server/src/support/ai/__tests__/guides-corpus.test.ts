import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderGuidesModule } from '../../../scripts/support-guides.js';
import { guideBody, pickGuides, wordsOf, type SupportGuide } from '../guides-corpus.js';
import { PUBLISHED_GUIDES } from '../guides.generated.js';

const HERE = dirname(fileURLToPath(import.meta.url));

describe('the published guides in the server (MUT-1244)', () => {
  it('the generated copy is up to date with src/content/guides (else: npm --prefix server run guides:sync)', () => {
    expect(readFileSync(resolve(HERE, '../guides.generated.ts'), 'utf8')).toBe(renderGuidesModule());
  });

  it('holds every guide, each with Arabic and English', () => {
    const files = readdirSync(resolve(HERE, '../../../../../src/content/guides')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
    expect(PUBLISHED_GUIDES.map((g) => g.id).sort()).toEqual(files.sort());
    for (const g of PUBLISHED_GUIDES) expect(g.title.ar && g.title.en && g.steps.length).toBeTruthy();
  });
});

describe('pickGuides (MUT-1244)', () => {
  it('the guide the person had open comes first', () => {
    const picked = pickGuides(PUBLISHED_GUIDES, { text: 'it does not work', guideId: 'tax-authority' });
    expect(picked[0]!.id).toBe('tax-authority');
  });

  it('matches by shared words in any language', () => {
    expect(pickGuides(PUBLISHED_GUIDES, { text: 'How do I invite my accountant?' }).map((g) => g.id)).toContain('accountant-access');
    expect(pickGuides(PUBLISHED_GUIDES, { text: 'كيف أربط ملفي بسلطة الضرائب؟' }).map((g) => g.id)[0]).toBe('tax-authority');
  });

  it('no guide when nothing is shared', () => {
    expect(pickGuides(PUBLISHED_GUIDES, { text: 'xyzzy plugh' })).toEqual([]);
  });

  it('at most three', () => {
    const many: SupportGuide[] = Array.from({ length: 5 }, (_, i) => ({ id: `g${i}`, title: { ar: 'فاتورة', en: 'invoice receipt' }, lead: { ar: '', en: 'invoice receipt' }, steps: [] }));
    expect(pickGuides(many, { text: 'invoice receipt' })).toHaveLength(3);
  });

  it('folds Arabic letters and the article', () => {
    expect([...wordsOf('الفاتورة')]).toEqual([...wordsOf('فاتوره')]);
  });

  it('reads a guide in the thread’s language, English when Hebrew is missing', () => {
    const g: SupportGuide = { id: 'x', title: { ar: 'عنوان', en: 'Title' }, lead: { ar: 'مقدمة', en: 'Lead' }, steps: [{ text: { ar: 'خطوة', en: 'Step' } }] };
    expect(guideBody(g, 'ar')).toBe('عنوان\nمقدمة\n1. خطوة');
    expect(guideBody(g, 'he')).toBe('Title\nLead\n1. Step');
  });
});
