import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { StatementRead } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-1391 (epic MUT-432): what Claude sent at once is one row of To review and one line on Home; it opens its rows, each
 * with its profile, and Confirm waits until none lacks one.
 */
const READ = REVIEW_ID[1];
const PAGE = `/p/${ORG_A}/expenses/statements/${READ}`;
type Row = NonNullable<StatementRead['reading']>['transactions'][number];

const row = (rowKey: string, description: string, over: Partial<Row> = {}): Row => ({
  page: 1, date: '2026-12-02', description, category: null, amountMinor: '-1200', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey,
  suggestion: { choice: 'EXPENSE', reason: null }, matches: [], choice: null, suggestedProfileId: ORG_A, profileId: ORG_A, ...over,
});
function sent(transactions: Row[], over: Partial<StatementRead> = {}): StatementRead {
  return {
    id: READ, source: 'agent', status: 'DONE', version: 1, failReason: null, pagesTotal: 1, pagesDone: 1, expiresAt: '2026-12-10T00:00:00Z', createdAt: '2026-12-03T00:00:00Z',
    periodFrom: null, periodTo: null, total: null, currency: null, hasFile: false, paymentAccountId: null, paymentAccount: null, accountSuggestion: null,
    targets: [{ id: ORG_A, name: 'Rana Studio' }, { id: ORG_B, name: 'Haddad Office' }],
    reading: { kind: 'unknown', accountTail: null, statementDate: null, currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [] },
    ...over,
  };
}
const batch = (over: Partial<ReturnType<typeof reviewItem>> = {}) =>
  reviewItem({ id: `claude:${READ}`, source: 'CLAUDE', kind: 'BATCH', direction: 'UNKNOWN', rows: 13, missing: ['PROFILE'], opens: { kind: 'STATEMENT', id: READ }, read: { party: null, amountMinor: null, currency: null, date: null }, ...over });

function portal(path: string, routes: Record<string, Handler> = {}) {
  const account = me();
  account.user.features = ['review_inbox', 'agent_reviews'];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items: [batch()], nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: 1, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 }, fromAgent: 0, fromClaude: { reviewId: READ, reviews: 1, rows: 13, sentAt: '2026-12-03T00:00:00Z' } }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('what Claude sent (MUT-1391)', () => {
  it('is one row of To review that says a profile is missing and opens its rows, with no Confirm in the list', async () => {
    portal(`/p/${ORG_A}/review`);
    const link = await screen.findByRole('link', { name: 'From Claude · 13 rows' });
    expect(link).toHaveAttribute('href', PAGE);
    const item = link.closest('li')!;
    expect(within(item).getByText('Which profile?')).toBeInTheDocument();
    expect(within(item).queryByRole('checkbox')).toBeNull();
    expect(within(item).queryByRole('button', { name: 'Confirm' })).toBeNull();
  });

  it('opened by the link Claude gives, goes to its rows and counts the visit once', async () => {
    portal(`/p/${ORG_A}/review?item=claude:${READ}`, { [`GET /v1/bank-statements/reads/${READ}`]: () => ok(sent([row('a', 'Carmel Print')])) });
    expect(await screen.findByRole('heading', { name: 'From Claude' })).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('claude_review_opened', {}));
    expect(trackPortal.mock.calls.filter(([name]) => name === ('claude_review_opened' as never))).toHaveLength(1);
  });

  it('keeps a row with no profile in To decide and Confirm off until one is chosen', async () => {
    let doc = sent([row('a', 'Carmel Print'), row('b', 'חנות חדשה', { suggestedProfileId: null, profileId: null })]);
    const { api, user } = portal(PAGE, {
      [`GET /v1/bank-statements/reads/${READ}`]: () => ok(doc),
      [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => {
        expect(body).toEqual({ choices: [{ rowKey: 'b', targetProfileId: ORG_B }] });
        doc = sent([doc.reading!.transactions[0]!, row('b', 'חנות חדשה', { suggestedProfileId: null, profileId: ORG_B })], { version: 2, status: 'REVIEW' });
        return ok(doc);
      },
      [`POST /v1/bank-statements/reads/${READ}/confirm`]: () =>
        ok({ readId: READ, confirmId: 'c1', status: 'CONFIRMED', statementMonth: '2026-12', counts: { addedExpense: 2, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0, profiles: [{ profileId: ORG_A, addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 }, { profileId: ORG_B, addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 }] } }),
    });
    const decide = await screen.findByRole('region', { name: 'To decide' });
    expect(screen.getByTestId('statement-confirm')).toBeDisabled();
    await user.selectOptions(within(decide).getByRole('combobox', { name: 'Profile' }), ORG_B);
    await waitFor(() => expect(screen.getByTestId('statement-confirm')).toBeEnabled());
    await user.click(screen.getByTestId('statement-confirm'));
    const summary = await screen.findByTestId('statement-summary');
    expect(within(summary).getAllByTestId('statement-summary-profile')).toHaveLength(2);
    expect(within(summary).queryByText('The statement file is deleted.')).toBeNull();
    expect(within(summary).getByRole('link', { name: 'To review' })).toHaveAttribute('href', `/p/${ORG_A}/review`);
    // The API counts the Confirm; the portal's statement event is for uploaded statements.
    expect(trackPortal.mock.calls.map(([name]) => name)).not.toContain('statement_confirmed');
    expect(api.count(`POST /v1/bank-statements/reads/${READ}/confirm`)).toBe(1);
  });

  it('is a line on Home with its rows, opening them, and is not counted as a statement', async () => {
    const { user } = portal(`/p/${ORG_A}`, { [`GET /v1/bank-statements/reads/${READ}`]: () => ok(sent([row('a', 'Carmel Print')])) });
    const group = await screen.findByRole('region', { name: 'From Claude' });
    expect(group).toHaveTextContent('13 rows to review');
    expect(screen.queryByRole('region', { name: 'Statements to review' })).toBeNull();
    const all = within(group).getByRole('link', { name: 'From Claude' });
    expect(all).toHaveAttribute('href', PAGE);
    await user.click(all);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('home_review_group_opened', { group: 'claude' }));
  });
});
