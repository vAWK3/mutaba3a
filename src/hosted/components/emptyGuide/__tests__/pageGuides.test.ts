import { describe, expect, it } from 'vitest';
import { isGuideId, loadGuide } from '../../../../content/guides';
import { EMPTY_GUIDE_PAGES, PAGE_GUIDES, guideForPage } from '../pageGuides';

/** MUT-1455: the page → guide table names real portal guides, and each empty page that has a row offers its own guide. */
describe('PAGE_GUIDES', () => {
  it('names a guide file for the portal on every page that has one', async () => {
    for (const page of EMPTY_GUIDE_PAGES) {
      const id = PAGE_GUIDES[page];
      if (id === null) continue;
      expect(isGuideId(id), `${page}: ${id}`).toBe(true);
      expect((await loadGuide(id)).surfaces, `${page}: ${id}`).toContain('portal');
    }
  });

  it('Clients offers the client and statement guide, Bills the bill guide', () => {
    expect(guideForPage('customers', { invoicing: false })).toBe('add-a-client-and-read-a-statement');
    expect(guideForPage('bills', { invoicing: false })).toBe('record-and-pay-a-bill');
  });

  it('Income offers its guide only where invoicing is on', () => {
    expect(guideForPage('income', { invoicing: false })).toBeNull();
    expect(guideForPage('income', { invoicing: true })).toBe('issue-first-invoice');
  });
});
