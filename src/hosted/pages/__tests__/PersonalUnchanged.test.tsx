import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import en from '../../i18n/en.json';
import ar from '../../i18n/ar.json';
import he from '../../i18n/he.json';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { C1, CUSTOMERS, RECEIVABLES, page } from './fixtures';

/**
 * MUT-2031 (ADR-644, epic MUT-2025): a personal profile keeps its own words on Income and Expenses, even with the flags
 * that turn the business words on (`business_terms`, `invoicing`) on for the person. Owed, Received and Spent never become
 * To collect, Collected or To pay here. The ar and he words are the ones shipped today (glossary "Personal profiles").
 */
const WORDS = {
  en: { owed: 'Owed', received: 'Received', business: ['To collect', 'Collected', 'Partly collected'] },
  ar: { owed: 'المستحق', received: 'المستلَم', business: ['للتحصيل', 'محصَّل'] },
  he: { owed: 'חוב פתוח', received: 'התקבל', business: ['לגבייה'] },
} as const;

function personalPortal(path: string, language: keyof typeof WORDS) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const own = profile({
    writerOfRecord: null,
    owned: true,
    isPersonalDefault: true,
    type: 'PERSONAL',
    business: false,
    income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false },
    access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' },
  });
  const person = me([own]);
  person.user.features = [...person.user.features, 'business_terms', 'invoicing'];
  return stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/receivables': () => ok(page(RECEIVABLES)),
    'GET /v1/expenses': () => ok(page([{ id: 'e1', occurredOn: '2026-10-01', amount: '45.50', currency: 'ILS', title: 'Bread', vendor: null, categoryId: null, customerId: C1, projectId: null, notes: null, createdByUserId: 'u1', version: 1, createdAt: '', updatedAt: '' }])),
    'GET /v1/expense-categories': () => ok({ items: [] }),
  }) && renderPortal(path);
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('a personal profile on Income and Expenses (MUT-2031)', () => {
  // Hebrew is built behind VITE_HEBREW_UI, so its words are pinned in the dictionary below, not through a render.
  for (const language of ['en', 'ar'] as const) {
    it(`Income reads ${WORDS[language].owed} / ${WORDS[language].received} in ${language}, never the business words`, async () => {
      personalPortal(`/p/${ORG_A}/owed`, language);
      expect(await screen.findByRole('tab', { name: WORDS[language].owed })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: WORDS[language].received })).toBeInTheDocument();
      await screen.findAllByText('Al-Quds Bakery');
      for (const word of WORDS[language].business) expect(document.body.textContent).not.toContain(word);
    });
  }

  it('Expenses reads as before: a plain list, no To pay or Paid state', async () => {
    personalPortal(`/p/${ORG_A}/expenses`, 'en');
    const table = await screen.findByRole('table', { name: 'Expenses' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Bread');
    for (const word of ['To pay', 'Partly paid', 'Without document']) expect(document.body.textContent).not.toContain(word);
  });
});

/** The personal words as the dictionaries hold them today (docs/i18n/glossary.md, "Personal profiles"). */
describe('the personal words in the dictionaries (MUT-2031)', () => {
  const read = (dictionary: unknown, path: string) => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], dictionary);
  const PINNED: Record<string, { en: string; ar: string; he: string }> = {
    'hosted.invoices.tabs.owed': { en: 'Owed', ar: 'المستحق', he: 'חוב פתוח' },
    'hosted.invoices.tabs.received': { en: 'Received', ar: 'المستلَم', he: 'התקבל' },
    'hosted.income.kindOwed': { en: 'Owed', ar: 'مستحق', he: 'חוב פתוח' },
    'hosted.income.kindReceived': { en: 'Received', ar: 'مستلم', he: 'התקבל' },
    'hosted.status.item.PARTIALLY_PAID': { en: 'Partly received', ar: 'مستلَم جزئيًا', he: 'התקבל חלקית' },
    'hosted.status.item.PAID': { en: 'Settled', ar: 'مسدّد', he: 'מסולק' },
    'hosted.status.customer.OUTSTANDING': { en: 'Outstanding', ar: 'عليه مستحقات', he: 'חוב פתוח' },
    'hosted.status.customer.SETTLED': { en: 'Settled', ar: 'مسدَّد', he: 'מסולק' },
  };
  for (const [path, words] of Object.entries(PINNED)) {
    it(`${path} reads ${words.en}`, () => {
      expect([read(en, path), read(ar, path), read(he, path)]).toEqual([words.en, words.ar, words.he]);
    });
  }
});
