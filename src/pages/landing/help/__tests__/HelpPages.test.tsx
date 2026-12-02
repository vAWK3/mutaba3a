import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import type { HelpLanguage } from '../../../../content/help/types.ts';

/**
 * MUT-692: the three templates (index, explainer, Q and A) and the not-in-Hebrew page in Arabic, English and Hebrew,
 * from a catalog built with the real `helpCatalog` over test pages, with a recorded review so the last-reviewed line
 * (MUT-698) and the dated rule show.
 */
vi.mock('../../../../content/help', async () => {
  const { helpCatalog } = await import('../../../../content/help/catalog.ts');
  const SOURCE = 'https://www.gov.il/he/departments/israel_tax_authority';
  const t = (base: string, he = true) => ({ ar: `${base} ع`, en: `${base} en`, ...(he ? { he: `${base} עב` } : {}) });
  const label = { ar: 'صفحة سلطة الضرائب', en: "The Tax Authority's page", he: 'אתר רשות המסים' };
  const files = [
    {
      name: 'rule-page.json',
      json: {
        slug: 'rule-page',
        type: 'explainer',
        cluster: 'allocation',
        status: 'published',
        languages: ['ar', 'en', 'he'],
        title: t('Rule title'),
        description: t('Rule description'),
        lead: t('Rule lead'),
        blocks: [
          { kind: 'dated-rule', text: t('From 5,000 ₪ before VAT'), asOf: '2026-06-01', source: SOURCE },
          { kind: 'h2', text: t('Section') },
          { kind: 'list', items: [t('Item one'), t('Item two')] },
        ],
        sources: [{ url: SOURCE, label, authority: 'tax-authority' }],
        citesRule: true,
        related: ['questions-page', 'arabic-english-page'],
      },
    },
    {
      name: 'questions-page.json',
      json: {
        slug: 'questions-page',
        type: 'qa',
        cluster: 'allocation',
        status: 'published',
        languages: ['ar', 'en', 'he'],
        title: t('Questions title'),
        description: t('Questions description'),
        lead: t('Questions lead'),
        blocks: [],
        qa: [
          { q: t('First question'), a: t('First answer') },
          { q: t('Second question'), a: t('Second answer') },
        ],
        sources: [],
        citesRule: false,
        related: [],
      },
    },
    {
      name: 'arabic-english-page.json',
      json: {
        slug: 'arabic-english-page',
        type: 'explainer',
        cluster: 'receipts',
        status: 'published',
        languages: ['ar', 'en'],
        title: t('Receipts title', false),
        description: t('Receipts description', false),
        lead: t('Receipts lead', false),
        blocks: [],
        sources: [],
        citesRule: false,
        related: [],
      },
    },
  ];
  const reviews = [{ page: 'rule-page', languages: ['ar', 'en', 'he'], date: '2026-11-15', reviewer: 'accountant', ticket: 'MUT-698', note: '' }];
  return { HELP: helpCatalog({ files, reviews: reviews as never }) };
});

const { HelpShell } = await import('../HelpShell');
const { HelpIndexPage } = await import('../HelpIndexPage');
const { HelpArticlePage } = await import('../HelpArticlePage');
const { HELP_COPY, SUPPORT_EMAIL } = await import('../copy');

const inShell = (language: HelpLanguage, node: ReactNode) => render(<HelpShell language={language}>{node}</HelpShell>);

describe('help templates (MUT-692)', () => {
  it('the index lists each topic with its pages in the language, and the support address', () => {
    inShell('ar', <HelpIndexPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HELP_COPY.ar.helpCentre);
    expect(screen.getByRole('heading', { level: 2, name: HELP_COPY.ar.clusters.allocation })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rule title ع' })).toHaveAttribute('href', '/help/rule-page');
    expect(screen.getByRole('link', { name: SUPPORT_EMAIL })).toHaveAttribute('href', `mailto:${SUPPORT_EMAIL}`);
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
  });

  it('the Hebrew index hides the topic without Hebrew and names it in one line', () => {
    inShell('he', <HelpIndexPage />);
    expect(document.documentElement).toHaveAttribute('lang', 'he');
    expect(screen.queryByRole('heading', { level: 2, name: HELP_COPY.he.clusters.receipts })).not.toBeInTheDocument();
    expect(screen.getByText(HELP_COPY.he.alsoIn!, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rule title עב' })).toHaveAttribute('href', '/he/help/rule-page');
  });

  it('an explainer that cites a rule: the dated rule, the source in a new tab, last reviewed with a Levantine month', () => {
    inShell('ar', <HelpArticlePage slug="rule-page" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Rule title ع');
    expect(screen.getByText('Rule lead ع')).toBeInTheDocument();
    expect(screen.getByText('كما في 1 حزيران 2026، وفق سلطة الضرائب:')).toBeInTheDocument();
    expect(screen.getByText('آخر مراجعة: 15 تشرين الثاني 2026')).toBeInTheDocument();
    const sources = screen.getAllByRole('link', { name: /صفحة سلطة الضرائب/ });
    for (const link of sources) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(screen.getByRole('navigation', { name: HELP_COPY.ar.breadcrumb })).toBeInTheDocument();
    const rail = screen.getByRole('complementary');
    expect(within(rail).getByRole('link', { name: 'Rule title ع' })).toHaveAttribute('aria-current', 'page');
    expect(within(rail).getByRole('link', { name: 'Receipts title ع' })).toBeInTheDocument();
  });

  it('the language switch lists only the page\'s languages, each link in its own language', () => {
    inShell('en', <HelpArticlePage slug="arabic-english-page" />);
    const nav = screen.getByRole('navigation', { name: HELP_COPY.en.langLabel });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/help/arabic-english-page', '/en/help/arabic-english-page']);
    expect(links.map((link) => link.getAttribute('lang'))).toEqual(['ar', 'en']);
    expect(links[1]).toHaveAttribute('aria-current', 'page');
  });

  it('a Q and A page: one heading per question with its own anchor; no last-reviewed line without a cited rule', () => {
    inShell('en', <HelpArticlePage slug="questions-page" />);
    expect(screen.getByRole('heading', { level: 2, name: 'First question en' })).toHaveAttribute('id', 'q1');
    expect(screen.getByRole('heading', { level: 2, name: 'Second question en' })).toHaveAttribute('id', 'q2');
    expect(screen.queryByText(/Last reviewed/)).not.toBeInTheDocument();
  });

  it('a page without Hebrew under /he/help offers Arabic and English, no redirect', () => {
    inShell('he', <HelpArticlePage slug="arabic-english-page" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HELP_COPY.he.notInLanguage!);
    // The page's own buttons and the header's language switch both name the language: every one of them agrees.
    for (const link of screen.getAllByRole('link', { name: 'العربية' })) expect(link).toHaveAttribute('href', '/help/arabic-english-page');
    for (const link of screen.getAllByRole('link', { name: 'English' })) expect(link).toHaveAttribute('href', '/en/help/arabic-english-page');
  });

  it('an unknown slug is the help 404 in the language, with one way out', () => {
    inShell('he', <HelpArticlePage slug="no-such-page" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HELP_COPY.he.notFound);
    expect(screen.getByRole('link', { name: HELP_COPY.he.toHelp })).toHaveAttribute('href', '/he/help');
  });

  it('the signup button never names a plan, in every language', () => {
    for (const language of ['ar', 'en', 'he'] as const) {
      const { unmount } = inShell(language, <HelpIndexPage />);
      const cta = document.querySelector('[data-part="help-cta"]');
      expect(cta?.textContent).toMatch(new RegExp(`${HELP_COPY[language].signup}|${HELP_COPY[language].request}`));
      expect(cta?.textContent).not.toMatch(/Start free|Starter|ابدأ مجانًا/);
      unmount();
    }
  });
});
