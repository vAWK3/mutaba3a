import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Receivable, StatementRead } from '../../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../../__tests__/harness';
import { MeProvider, ProfileProvider } from '../../../session/me';
import { ToastProvider } from '../../../components/Toast';
import { CUSTOMERS, PROJECTS, receivable } from '../../__tests__/fixtures';
import type { ReviewRow } from '../../../data/statementReview';
import { ShortInvoice, type HeldPayment } from '../ShortInvoice';

vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

/** MUT-2763: a statement's money in, short of what the client owes: an answer records the payment and links the row to it. */
const R = 'b1111111-1111-4111-8111-111111111111';
const PAY = 'c1111111-1111-4111-8111-111111111111';
const C1 = CUSTOMERS[0].id;
const access = { payments: 'read-write', capture: 'read-write', expenses: 'read-write' } as const;
const BUSINESS = profile({ writerOfRecord: null, isPersonalDefault: false, owned: true, type: 'BUSINESS', access, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem' });
const ROW: ReviewRow = { rowKey: 'k1', page: 1, date: '2026-12-14', description: 'transfer', amountMinor: '369930', currency: 'ILS', original: null, moneyIn: true, undecided: false, suggestion: { choice: 'INCOME', reason: null, customerId: C1 }, matches: [], choice: null, suggestedProfileId: null } as ReviewRow;
const READ = { id: 'r', paymentAccount: { id: 'acc', kind: 'BANK' } } as unknown as StatementRead;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');

function open({ features = ['withholding_tax'], settle = () => json({ receivable: {}, payment: { id: PAY } }, 201), held = null as HeldPayment | null, issued = null as string | null, row = ROW } = {}) {
  const posts: StubRequest[] = [];
  const owed: Receivable = { ...receivable(R, C1, PROJECTS[0].id, '3894.00', 'DUE', '2026-12-30'), origin: 'ADJUSTMENT' };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
    if (method === 'GET' && url.pathname === '/v1/receivables') return json({ items: url.searchParams.get('origin') === 'ADJUSTMENT' ? [owed] : issued && url.searchParams.get('origin') === 'ISSUED_DOCUMENT' ? [{ ...owed, id: 'inv', origin: 'ISSUED_DOCUMENT', outstanding: issued }] : [], nextCursor: null });
    if (method === 'POST') {
      posts.push({ method, url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
      return settle();
    }
    return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
  }));
  const person = me([BUSINESS]);
  person.user.features = features;
  const onPaid = vi.fn();
  const onHeld = vi.fn();
  function Row() {
    const [kept, setKept] = useState(held);
    return <ShortInvoice row={row} profile={BUSINESS} customerId={C1} read={READ} held={kept} onHeld={(next) => (onHeld(next), setKept(next))} onPaid={onPaid} />;
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ProfileProvider profile={BUSINESS}>
            <ToastProvider>
              <Row />
            </ToastProvider>
          </ProfileProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { posts, onPaid, onHeld, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('ShortInvoice (MUT-2763)', () => {
  it('Withheld at source pays all of what was owed with the difference withheld, then links the row', async () => {
    const { posts, onPaid, user } = open();
    expect(strip((await screen.findByTestId('statement-short')).textContent)).toContain('To collect ₪3,894.00');
    expect(strip(screen.getByTestId('statement-short').textContent)).toContain('₪194.70 less than owed');
    await user.click(screen.getByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url.pathname).toBe(`/v1/receivables/${R}/settle`);
    expect(posts[0]!.body).toEqual({ amount: '3894.00', paidAt: '2026-12-14', method: 'BANK', paymentAccountId: 'acc', withholding: { amount: '194.70' } });
    expect(onPaid).toHaveBeenCalledWith(PAY);
  });

  it('Still to collect pays what came in and withholds nothing', async () => {
    const { posts, onPaid, user } = open();
    await user.click(await screen.findByRole('button', { name: 'Still to collect' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    expect(posts[0]!.body).toEqual({ amount: '3699.30', paidAt: '2026-12-14', method: 'BANK', paymentAccountId: 'acc' });
  });

  it('a refused payment links nothing and holds nothing', async () => {
    const { posts, onPaid, onHeld, user } = open({ settle: () => json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { reason: 'PAYMENT_EXCEEDS_OUTSTANDING' }, requestId: 'r' } }, 422) });
    await user.click(await screen.findByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Withheld at source' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Still to collect' })).toBeTruthy();
    expect(onPaid).not.toHaveBeenCalled();
    expect(onHeld).not.toHaveBeenCalled();
  });

  const dated = (occurredOn: string): ReviewRow => ({ ...ROW, choice: { choice: 'INCOME', categoryId: null, customerId: C1, link: null, description: null, occurredOn, sign: null, targetProfileId: null, updatedAt: '2026-12-15T00:00:00.000Z' } });

  it('the payment takes the day the person gave the row', async () => {
    const { posts, onPaid, user } = open({ row: dated('2026-12-11') });
    await user.click(await screen.findByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    expect(posts[0]!.body).toMatchObject({ paidAt: '2026-12-11' });
  });

  it('a day too far from the bank’s to stay linked asks nothing', async () => {
    open({ row: dated('2026-12-06') });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('statement-short')).toBeNull();
  });

  it('a refusal ends its attempt: the same answer after the month is reopened goes out on a new key', async () => {
    let closed = true;
    const { posts, onPaid, user } = open({
      settle: () => {
        if (!closed) return json({ receivable: {}, payment: { id: PAY } }, 201);
        closed = false;
        return json({ error: { code: 'PERIOD_CLOSED', message: 'x', details: { month: '2026-12', closedThrough: '2026-12' }, requestId: 'r' } }, 409);
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Withheld at source' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith(PAY));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts[1]!.headers.get('Idempotency-Key')).not.toBe(posts[0]!.headers.get('Idempotency-Key'));
  });

  it('a lost answer leaves only the same answer, sent again as it was on the same key', async () => {
    let first = true;
    const { posts, onPaid, onHeld, user } = open({
      settle: () => {
        if (!first) return json({ receivable: {}, payment: { id: PAY } }, 201);
        first = false;
        throw new TypeError('Failed to fetch');
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(onHeld).toHaveBeenCalledWith(expect.objectContaining({ kind: 'lost', value: 'WITHHELD' })));
    expect(screen.queryByRole('button', { name: 'Still to collect' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Withheld at source' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith(PAY));
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts[1]!.headers.get('Idempotency-Key')).toBe(posts[0]!.headers.get('Idempotency-Key'));
  });

  it('an issued invoice of exactly the row is what it pays: nothing is asked', async () => {
    open({ issued: '3699.30' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('statement-short')).toBeNull();
  });

  it('a payment saved but not linked offers only the link, and records nothing more', async () => {
    const { posts, onPaid, user } = open({ held: { kind: 'paid', paymentId: PAY } });
    await user.click(await screen.findByRole('button', { name: 'Link to existing' }));
    expect(onPaid).toHaveBeenCalledWith(PAY);
    expect(posts).toHaveLength(0);
    expect(screen.queryByTestId('statement-short')).toBeNull();
  });

  it('with withholding off nothing is asked', async () => {
    open({ features: [] });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('statement-short')).toBeNull();
  });
});
