import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { Bill } from '../../../api/client';
import { WhatPaysSheet } from '../WhatPaysSheet';
import { clearHandOver, peekHandOver } from '../chequeHandOver';
import { billsForCheque, emptyDraft, type ChequeDraft } from '../chequeForm';

/** MUT-1827 (ux.md F3): the own-cheque card's "What does it pay?": the payee's open bills, oldest first, then An expense. */

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

const bill = (over: Partial<Bill>): Bill => ({ id: 'b1', vendor: 'Ramallah Print House', currency: 'ILS', status: 'OPEN', issueDate: '2026-11-01', dueDate: '2026-12-01', outstanding: '4680.00', ...over }) as Bill;
const own: ChequeDraft = { ...emptyDraft('own1'), number: '004812', bankCode: '10', branch: '912', account: '165521', maturityOn: '2026-12-20', amount: '4680.00', drawerName: 'My Firm', payee: 'Ramallah Print House', imageFileId: 'img-1', readId: 'read-1', own: true };

describe('billsForCheque', () => {
  it('keeps the payee\'s open bills in the cheque\'s currency, oldest first; no payee read: every open bill', () => {
    const bills = [bill({ id: 'new', issueDate: '2026-12-01' }), bill({ id: 'old', issueDate: '2026-10-01' }), bill({ id: 'other', vendor: 'Acme' }), bill({ id: 'usd', currency: 'USD' }), bill({ id: 'paid', status: 'SETTLED' })];
    expect(billsForCheque(bills, 'ramallah print house', 'ILS').map((b) => b.id)).toEqual(['old', 'new']);
    expect(billsForCheque(bills, '', 'ILS').map((b) => b.id)).toEqual(['old', 'other', 'new']);
  });
});

describe('WhatPaysSheet', () => {
  beforeEach(() => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    navigate.mockReset();
    clearHandOver();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [bill({ id: 'b1' }), bill({ id: 'b2', vendor: 'Acme' })], nextCursor: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  });
  afterEach(() => vi.unstubAllGlobals());

  const mount = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HostedLanguageProvider>
          <WhatPaysSheet profileId="org-1" draft={own} currency="ILS" onClose={vi.fn()} />
        </HostedLanguageProvider>
      </QueryClientProvider>,
    );

  it('a bill hands the cheque over, made out to its payee, and opens that bill\'s Record payment', async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.queryByTestId('what-pays-bill-b2')).toBeNull();
    await user.click(await screen.findByTestId('what-pays-bill-b1'));
    expect(peekHandOver('bill', 'b1')?.draft).toMatchObject({ number: '004812', drawerName: 'Ramallah Print House', imageFileId: 'img-1', own: false });
    expect(navigate).toHaveBeenCalledWith({ to: '/p/org-1/expenses', search: { view: 'bills', bill: 'b1', billPane: 'pay' } });
  });

  it('An expense opens Log expense with the cheque', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('what-pays-expense'));
    expect(peekHandOver('expense')).toMatchObject({ currency: 'ILS', draft: { drawerName: 'Ramallah Print House' } });
    expect(navigate).toHaveBeenCalledWith({ to: '/p/org-1/expenses', search: { newExpense: '1' } });
  });
});
