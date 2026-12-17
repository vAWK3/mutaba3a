import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { IssuingSetup, ProfileHome } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { C1, CUSTOMERS } from './fixtures';

const { trackPortal } = vi.hoisted(() => ({
  trackPortal: vi.fn(async () => {}),
}));
vi.mock('../../analytics/portalAnalytics', async (original) => ({
  ...(await original<typeof import('../../analytics/portalAnalytics')>()),
  trackPortal,
}));

/**
 * MUT-2145 (epic MUT-2131, layout A): the business Home. The lane leads with Issue document and Record without document,
 * Needs you keeps the portal's own groups, Recent documents merges issued and supplier documents, Recent customers opens
 * the customer, a section with nothing is not drawn, a failed one is one row with Try again, and no amount is on the page.
 */

const HOME = `/p/${ORG_A}`;
const SETUP: IssuingSetup = {
  steps: {
    details: 'done',
    logo: 'later',
    defaults: 'done',
    numbering: 'done',
    taxAuthority: 'later',
  },
  canIssue: true,
  missing: [],
  introSeen: true,
  hasLogo: false,
  hasSignature: false,
  hasStamp: false,
  country: 'IL',
  countryLocked: false,
  liveJurisdictions: ['IL'],
};
const issuer = {
  legalName: 'Studio',
  vatId: '516123452',
  country: 'IL',
  dealerType: 'LICENSED',
  address: null,
  city: null,
  phone: null,
  email: null,
  website: null,
  ink: 'BLACK',
  documentStyle: 'PROFESSIONAL',
  pricesIncludeVat: false,
  defaultLanguage: 'en',
  paymentTermsDays: 30,
  bankDetails: null,
  footerNote: null,
  version: 1,
};
const RULES = {
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [],
    dealerTypes: [
      {
        value: 'LICENSED',
        labelKey: 'IL.LICENSED',
        issues: ['TAX_INVOICE', 'RECEIPT'],
        exemptFromVat: false,
        defaultType: 'TAX_INVOICE',
        entryTypes: { owed: [], received: [] },
        quoteTargets: [],
      },
    ],
    clearance: null,
    vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
};

const D = (n: number) => `d000000${n}-0000-4000-8000-000000000000`;
const R = (n: number) => `e000000${n}-0000-4000-8000-000000000000`;
const issued = (n: number, issuedOn: string, over: Partial<ProfileHome['documents']['items'][number]> = {}) => ({
  id: D(n),
  kind: 'TAX_INVOICE' as const,
  number: `INV-${n}`,
  customerName: `Customer ${n}`,
  issuedOn,
  problem: null,
  ...over,
});
const received = (n: number, receivedOn: string) => ({
  id: R(n),
  kind: 'BILL' as const,
  party: `Supplier ${n}`,
  receivedOn,
});

function homeRead(over: Partial<ProfileHome> = {}): ProfileHome {
  return {
    profileId: ORG_A,
    generatedAt: '2026-12-17T10:00:00.000Z',
    needsYou: { status: 'ok', cards: [], overflow: {} },
    documents: { status: 'ok', items: [] },
    received: { status: 'ok', items: [] },
    customers: { status: 'ok', items: [] },
    accountant: null,
    statements: null,
    ...over,
  } as ProfileHome;
}

function portal(
  options: {
    features?: string[];
    read?: Handler;
    routes?: Record<string, Handler>;
    path?: string;
    business?: boolean;
  } = {},
) {
  const shop = profile({
    writerOfRecord: null,
    owned: true,
    type: options.business === false ? 'PERSONAL' : 'BUSINESS',
    issuesInvoicesElsewhere: false,
    income: {
      received: true,
      owed: true,
      customer: 'linked-or-none',
      owedNeedsMatter: false,
    },
    access: {
      payments: 'read-write',
      expenses: 'read-write',
      capture: 'read-write',
    },
  });
  const account = me([shop]);
  account.user.features = [...account.user.features, 'invoicing', ...(options.features ?? ['business_home', 'issue_first', 'review_inbox'])];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok({ items: CUSTOMERS, nextCursor: null }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(issuer),
    'GET /v1/issuing/rules': () => ok(RULES),
    [`GET ${HOME}/home`.replace('/p/', '/v1/profiles/')]: options.read ?? (() => ok(homeRead())),
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? HOME), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('business Home, the lane (MUT-2145)', () => {
  it('leads with Issue document and Record without document, and Add income is not drawn', async () => {
    const { user } = portal();
    const lane = await screen.findByRole('region', { name: 'Add' });
    expect(await screen.findByRole('button', { name: 'Issue document' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record without document' })).toBeInTheDocument();
    expect(screen.getByText('A quote, invoice or receipt for a customer')).toBeInTheDocument();
    expect(within(lane).queryByRole('button', { name: 'Add income' })).toBeNull();
    // the lead stands above today's receipt actions
    const lead = screen.getByTestId('home-lead');
    expect(lead.compareDocumentPosition(lane) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Record without document' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('record_without_document_tapped', {
      from: 'home',
    });
  });

  it('Issue document opens the issue drawer and counts the start from home', async () => {
    const { user } = portal();
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
    await waitFor(() =>
      expect(trackPortal.mock.calls.some((c) => (c as unknown[])[0] === 'issue_document_started' && (c as unknown[][])[1] && ((c as unknown[][])[1] as { from: string }).from === 'home')).toBe(true),
    );
  });

  it('keeps Add income where the business does not issue here', async () => {
    portal({ features: ['business_home'] });
    const lane = await screen.findByRole('region', { name: 'Add' });
    expect(within(lane).getByRole('button', { name: 'Add income' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue document' })).toBeNull();
  });

  it('has no In & out switch, and ?view=in-out still opens In & out', async () => {
    portal();
    await screen.findByRole('region', { name: 'Needs you' });
    expect(screen.queryByRole('group', { name: 'View' })).toBeNull();
  });

  it('opens In & out from its link without the switch', async () => {
    portal({
      path: `${HOME}?view=in-out`,
      routes: {
        'GET /v1/summaries/activity': () => ok({ from: '2026-12-01', to: '2026-12-31', currencies: [] }),
      },
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'View' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
  });
});

describe('business Home, recent documents and customers (MUT-2145)', () => {
  it('merges issued and supplier documents by day, five at most, each opening its page', async () => {
    portal({
      read: () =>
        ok(
          homeRead({
            documents: {
              status: 'ok',
              items: [issued(1, '2026-12-10'), issued(2, '2026-12-08'), issued(3, '2026-12-01', { problem: 'not_sent' })],
            },
            received: {
              status: 'ok',
              items: [received(1, '2026-12-09'), received(2, '2026-12-05'), received(3, '2026-11-20')],
            },
          }),
        ),
    });
    const section = await screen.findByRole('region', {
      name: 'Recent documents',
    });
    const rows = within(section).getAllByRole('link');
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      `${HOME}/documents/issued/${D(1)}`,
      `${HOME}/expenses/receipts/${R(1)}`,
      `${HOME}/documents/issued/${D(2)}`,
      `${HOME}/expenses/receipts/${R(2)}`,
      `${HOME}/documents/issued/${D(3)}`,
    ]);
    expect(within(rows[1]!).getByText(/From a supplier · Bill/)).toBeInTheDocument();
    expect(within(rows[4]!).getByText(/Not sent/)).toBeInTheDocument();
    fireEvent.click(rows[1]!);
    expect(trackPortal).toHaveBeenCalledWith('home_document_opened', {
      direction: 'received',
      problem: false,
    });
    fireEvent.click(rows[4]!);
    await waitFor(() =>
      expect(trackPortal).toHaveBeenCalledWith('home_document_opened', {
        direction: 'issued',
        problem: true,
      }),
    );
  });

  it('shows recent customers, each opening the customer, and counts the open with no name', async () => {
    portal({
      read: () =>
        ok(
          homeRead({
            customers: {
              status: 'ok',
              items: [
                {
                  id: C1,
                  name: 'Al-Quds Bakery',
                  lastActivityOn: '2026-12-10',
                },
              ],
            },
          }),
        ),
    });
    const section = await screen.findByRole('region', {
      name: 'Recent customers',
    });
    const link = within(section).getByRole('link', { name: /Al-Quds Bakery/ });
    expect(link).toHaveAttribute('href', `${HOME}/clients/${C1}`);
    fireEvent.click(link);
    expect(trackPortal).toHaveBeenCalledWith('home_customer_opened', {});
  });

  it('keeps each name in the page direction and isolates only its text (right to left)', async () => {
    portal({
      read: () => ok(homeRead({ customers: { status: 'ok', items: [{ id: C1, name: 'Al-Quds Bakery', lastActivityOn: '2026-12-10' }] } })),
    });
    const section = await screen.findByRole('region', { name: 'Recent customers' });
    const name = within(section).getByText('Al-Quds Bakery');
    // dir="auto" on the block would align it by the name's own language; the block follows the page and a <bdi> holds the text.
    expect(name.tagName).toBe('BDI');
    expect(name.parentElement).toHaveClass('hp-home-recent-name');
    expect(name.parentElement).not.toHaveAttribute('dir');
  });

  it('draws its section headings above the display faces the right-to-left heading rules set (theme.css)', () => {
    const css = readFileSync(resolve(__dirname, '../../hosted.css'), 'utf8');
    // `:lang(ar) h2` / `:lang(he) h2` (0,1,1) beat a bare class (0,1,0): the heading is scoped under .hp-home-page.
    expect(css).toMatch(/\.hp-home-page \.hp-home-section-title \{[^}]*font-family: inherit/);
  });

  it('draws no amount anywhere on the page', async () => {
    portal({
      read: () =>
        ok(
          homeRead({
            documents: { status: 'ok', items: [issued(1, '2026-12-10')] },
          }),
        ),
    });
    await screen.findByRole('region', { name: 'Recent documents' });
    expect(screen.getByRole('main').querySelector('.hp-amount')).toBeNull();
    expect(screen.getByRole('main').textContent).not.toMatch(/₪|\d+\.\d{2}/);
  });

  it('draws no empty section for a new business: the lane and Needs you only', async () => {
    portal();
    await screen.findByRole('region', { name: 'Needs you' });
    await screen.findByText('Nothing needs you right now.');
    await waitFor(() =>
      expect(trackPortal).toHaveBeenCalledWith('home_viewed', {
        profile_kind: 'business',
        cards: 0,
        nudges: 0,
        partial: false,
      }),
    );
    expect(screen.queryByRole('region', { name: 'Recent documents' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Recent customers' })).toBeNull();
  });

  it('a failed section is one row with Try again, and the other sections and the lane stay', async () => {
    const read = vi.fn<Handler>(() =>
      ok(
        homeRead({
          documents: { status: 'error', items: [] },
          customers: {
            status: 'ok',
            items: [{ id: C1, name: 'Al-Quds Bakery', lastActivityOn: '2026-12-10' }],
          },
        }),
      ),
    );
    const { user } = portal({ read });
    const docs = await screen.findByRole('region', {
      name: 'Recent documents',
    });
    expect(within(docs).getByText("Couldn't load")).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Recent customers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue document' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Needs you' })).toBeInTheDocument();
    await waitFor(() =>
      expect(trackPortal).toHaveBeenCalledWith('home_viewed', {
        profile_kind: 'business',
        cards: 0,
        nudges: 0,
        partial: true,
      }),
    );
    await user.click(within(docs).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1));
  });

  it('a read that fails leaves the lane and Needs you, with a retry row for each recent section', async () => {
    portal({ read: () => fail(500, 'INTERNAL', 'x') });
    expect(await screen.findByRole('region', { name: 'Recent documents' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Recent customers' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Issue document' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Needs you' })).toBeInTheDocument();
  });
});

describe('business Home, Needs you (MUT-2145)', () => {
  it('holds the review groups in one box, then one line for each other kind', async () => {
    portal({
      routes: {
        'GET /v1/review/counts': () => ok({ total: 3, unknownDirection: 0, byDirection: { IN: 0, OUT: 3 } }),
        'GET /v1/review': () => ok({ items: [], nextCursor: null }),
        'GET /v1/summaries/organization': () =>
          ok({
            asOf: '2026-12-17',
            currencies: [
              {
                currency: 'ILS',
                outstanding: '0',
                overdue: '0',
                dueToday: '0',
                notYetDue: '0',
                unallocated: '0',
                proposed: '0',
                counts: {
                  customers: 1,
                  overdueCustomers: 1,
                  unallocatedPayments: 0,
                  openProposals: 0,
                },
                customers: [
                  {
                    customerId: C1,
                    status: 'OVERDUE',
                    daysOverdue: 5,
                    outstanding: '1',
                    overdue: '1',
                    dueToday: '0',
                    notYetDue: '0',
                    unallocated: '0',
                    oldestOverdueDueDate: null,
                    lastPaymentOn: null,
                    proposals: [],
                  },
                ],
              },
            ],
          }),
      },
    });
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    const review = await within(needs).findByRole('region', {
      name: 'Expenses to review',
    });
    expect(
      within(review).getByRole('heading', {
        level: 3,
        name: 'Expenses to review',
      }),
    ).toBeInTheDocument();
    const line = await within(needs).findByRole('link', {
      name: /Customers overdue/,
    });
    expect(line).toHaveAttribute('href', `${HOME}/owed`);
    expect(line.textContent).toContain('1');
    expect(within(needs).queryByText('Nothing needs you right now.')).toBeNull();
  });
});

describe("everyone else keeps today's page (MUT-2145)", () => {
  it('a personal profile keeps the switch and no Issue document', async () => {
    portal({ business: false });
    expect(await screen.findByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issue document' })).toBeNull();
  });

  it('without business_home the page is as it was, and the Home read is never asked', async () => {
    const { api } = portal({ features: ['issue_first'] });
    expect(await screen.findByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Waiting for you' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname.endsWith('/home'))).toBe(false);
  });
});
