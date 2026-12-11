/**
 * MUT-1432 (help pattern, MUT-1445): which guide an empty page offers in its one quiet row. One table, no per-page logic,
 * so the Help drawer's topic registry (MUT-1243) can import it. A page without a fitting guide shows no row.
 */
export const EMPTY_GUIDE_PAGES = ['income', 'expenses', 'customers', 'bills', 'reports'] as const;
export type EmptyGuidePage = (typeof EMPTY_GUIDE_PAGES)[number];

export const PAGE_GUIDES: Readonly<Record<EmptyGuidePage, string | null>> = {
  income: 'issue-first-invoice',
  expenses: 'receipts-by-email',
  customers: 'add-a-client-and-read-a-statement',
  bills: 'record-and-pay-a-bill',
  reports: 'see-where-your-money-went',
};

/** Income's guide is about issuing, so it shows only where invoicing is on (until MUT-1454 adds portal steps to record-income-and-expenses). */
export function guideForPage(page: EmptyGuidePage, facts: { invoicing: boolean }): string | null {
  if (page === 'income' && !facts.invoicing) return null;
  return PAGE_GUIDES[page];
}

/** The prompt key (ADR-383) that remembers a person hid the row, or that the page has had data. */
export const emptyGuideKey = (page: EmptyGuidePage) => `emptyGuide.${page}` as const;
