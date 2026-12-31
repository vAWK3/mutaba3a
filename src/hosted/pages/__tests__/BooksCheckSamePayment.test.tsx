import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2560 (R27): two entries that may be one payment, on the Books check of a firm whose money MTB3A owns. */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const APPLY = `POST /v1/books-check/findings/${uuid(301)}/apply`;
const UNDO = `POST /v1/books-check/findings/${uuid(301)}/undo`;
const DISMISS = `POST /v1/books-check/findings/${uuid(301)}/dismiss`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const pair = (blocked: string | null = null): BooksCheckFinding =>
  ({
    id: uuid(301), rule: 'R27', confidence: 'SUGGESTED', action: 'JOIN_PAYMENTS',
    actionArgs: {
      keepPaymentId: uuid(1), keepNumber: 'PAY-7', keepOn: '2026-11-05', keepAmountMinor: '40000', keepCustomer: null, keepProject: null, keepFrom: 'MTB3A',
      dropPaymentId: uuid(2), dropNumber: 'PAY-9', dropOn: '2026-11-06', dropAmountMinor: '40000', dropCustomer: 'Acme', dropProject: 'Appeal', dropFrom: 'MALAFAT',
      currency: 'ILS', blocked,
    },
    receiptIds: [], expenseIds: [], candidates: [], subjectOn: '2026-11-06', status: 'OPEN', otherProfile: null,
  }) as unknown as BooksCheckFinding;

function portal(finding: BooksCheckFinding, routes: Record<string, Handler> = {}) {
  const base = me([profile({ access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } })]);
  const run = { id: uuid(9), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R27: 1 }, exact: 0, suggested: 1 } };
  const api = stubApi({
    'GET /v1/me': () => ok({ ...base, booksCheck: { access: 'full' } }),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/books-check/latest': () => ok({ access: 'full', nextPlan: null, run, running: false, findings: [finding], dismissed: [], subjects: { receipts: {}, expenses: {} } } as unknown as BooksCheckLatest),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/check`), api };
}
const card = async () => within(await screen.findByRole('region', { name: /Same payment\?/ })).getByRole('article');

describe('the same payment twice (R27)', () => {
  it('shows both entries, which one stays, and where each was recorded', async () => {
    portal(pair());
    const c = within(await card());
    const [keep, drop] = [c.getByText('From MTB3A').closest('section')!, c.getByText('From Malafat').closest('section')!];
    expect(within(keep).getByText('This one stays')).toBeInTheDocument();
    expect(within(keep).getByText('PAY-7')).toBeInTheDocument();
    expect(within(drop).queryByText('This one stays')).toBeNull();
    expect(within(drop).getByText('Acme')).toBeInTheDocument();
    expect(within(drop).getByText('Appeal')).toBeInTheDocument();
  });

  it('Keep one joins them; Undo takes it back', async () => {
    const { user, api } = portal(pair(), {
      [APPLY]: () => ok({ finding: { ...pair(), status: 'APPLIED' }, affected: { receipts: [], expenses: [] } }),
      [UNDO]: () => ok({ finding: pair(), undone: true, affected: { receipts: [], expenses: [] } }),
    });
    await user.click(within(await card()).getByRole('button', { name: 'Keep one' }));
    expect(await screen.findByText('Recorded as one payment')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(UNDO)).toBe(1));
  });

  it('two with a document say so and offer only Ignore', async () => {
    const { user, api } = portal(pair('BOTH_DOCUMENTS'), { [DISMISS]: () => ok({ finding: { ...pair(), status: 'DISMISSED' } }) });
    const c = within(await card());
    expect(c.getByText('Both have a document')).toBeInTheDocument();
    expect(c.queryByRole('button', { name: 'Keep one' })).toBeNull();
    await user.click(c.getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(api.count(DISMISS)).toBe(1));
  });

  it('a refusal reads Changed since the check and offers Check again', async () => {
    const { user } = portal(pair(), { [APPLY]: () => fail(409, 'CONFLICT', { reason: 'BOTH_DOCUMENTS' }) });
    await user.click(within(await card()).getByRole('button', { name: 'Keep one' }));
    const c = within(await card());
    expect(await c.findByText('Changed since the check')).toBeInTheDocument();
    expect(c.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });
});
