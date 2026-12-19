import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { NextStep } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../Toast';
import { NextStepFooter, NextStepResult, type NextStepOutcome } from '../nextStep/NextStepResult';

/** MUT-1957 (option B): the result card renders the server's `next` in each state and decides nothing. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));
vi.mock('../ClientPicker', () => ({
  ClientPicker: ({ onChange, placeholder }: { onChange: (id: string) => void; placeholder?: string }) => (
    <button type="button" onClick={() => onChange('c1111111-1111-4111-8111-111111111111')}>
      {placeholder}
    </button>
  ),
}));

const PROFILE = 'a0000000-0000-4000-8000-000000000001';
const PAYMENT = 'b0000000-0000-4000-8000-000000000002';
const base: NextStep = { state: 'NONE', document: null, offers: [], place: null, why: null, reason: null, canSkip: null };
const doc = { id: 'd1111111-1111-4111-8111-111111111111', docType: 'TAX_INVOICE_RECEIPT' as const, number: 70045, documentDate: '2026-12-14' };
const ISSUED: NextStep = { ...base, state: 'ISSUED', document: doc };
const OFFER: NextStep = { ...base, state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: false }] };
const waits = (place: 'TO_ISSUE' | 'WITHOUT_DOCUMENT', why: NonNullable<NextStep['why']>, reason: string | null = null): NextStep => ({ ...base, state: 'WAITS', place, why, reason });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const onDone = vi.fn();
const openIssue = vi.fn();

function open(next: NextStep, extra: Partial<NextStepOutcome> = {}) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <NextStepResult profileId={PROFILE} outcome={{ saved: 'Payment recorded · $2,000 from Rami', next, path: 'settle', currency: 'USD', preference: 'PAYMENT_REQUEST_FIRST', onDone, ...extra }} />
          <NextStepFooter onDone={onDone} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const acted = () => trackPortal.mock.calls.filter(([event]) => event === 'money_next_step_acted').map(([, props]) => props);
const shown = () => trackPortal.mock.calls.filter(([event]) => event === 'money_next_step_shown').map(([, props]) => props);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  onDone.mockClear();
  openIssue.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('the result card by state (MUT-1957)', () => {
  it('ISSUED: the saved line, the document number and Show; shown is tracked once with closed values', async () => {
    const user = open(ISSUED);
    expect(screen.getByText('Payment recorded · $2,000 from Rami')).toBeInTheDocument();
    expect(screen.getByText('Document 70045 issued.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(onDone).toHaveBeenCalledOnce();
    expect(shown()).toEqual([{ path: 'settle', state: 'issued', doc_type: 'tax_invoice_receipt', preference: 'payment_request_first', currency: 'USD' }]);
    expect(acted()).toEqual([{ action: 'open_place', path: 'settle', preference: 'payment_request_first' }]);
  });

  it('OFFER: the document button with the approved label and Later; Later leaves it in To issue and says so', async () => {
    const user = open(OFFER);
    expect(screen.getByRole('button', { name: 'Issue a tax invoice/receipt' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.getByRole('link', { name: 'Waits in To issue' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue a tax invoice/receipt' })).not.toBeInTheDocument();
    expect(acted()[0]).toEqual({ action: 'later', path: 'settle', preference: 'payment_request_first' });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('OFFER on a recorded payment: Issue issues it through Issue all and the card then shows the document', async () => {
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
        calls.push(JSON.parse(String(init.body)));
        return json({ results: [{ entry: { kind: 'received', id: PAYMENT }, status: 'issued', reason: null, document: doc, next: ISSUED }], issued: 1 });
      }),
    );
    const user = open(OFFER, { payment: { id: PAYMENT, customerId: 'c1111111-1111-4111-8111-111111111111' } });
    await user.click(screen.getByRole('button', { name: 'Issue a tax invoice/receipt' }));
    expect(await screen.findByText('Document 70045 issued.')).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ customerId: 'c1111111-1111-4111-8111-111111111111', items: [{ kind: 'received', id: PAYMENT }] });
    expect(acted()[0]).toMatchObject({ action: 'issue', path: 'settle', doc_type: 'tax_invoice_receipt' });
  });

  it('OFFER on a Received or a bundle: Issue opens the issue flow and closes the drawer', async () => {
    const user = open(OFFER, { openIssue });
    await user.click(screen.getByRole('button', { name: 'Issue a tax invoice/receipt' }));
    expect(openIssue).toHaveBeenCalledWith(OFFER.offers[0]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('OFFER: a refused Issue shows the failure toast and keeps the offer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'INTERNAL', message: 'x', requestId: 'r' } }, 500)));
    const user = open(OFFER, { payment: { id: PAYMENT, customerId: null } });
    await user.click(screen.getByRole('button', { name: 'Issue a tax invoice/receipt' }));
    expect(await screen.findByText(/Nothing was issued/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue a tax invoice/receipt' })).toBeInTheDocument();
  });

  it('WAITS in To issue (Later, offer off): the place is the link, no second line', () => {
    open(waits('TO_ISSUE', 'OFFER_OFF'));
    const link = screen.getByRole('link', { name: 'Waits in To issue' });
    expect(link).toHaveAttribute('href', `/p/${PROFILE}/documents/to-issue`);
    expect(screen.queryByText(/couldn't be issued/)).not.toBeInTheDocument();
    expect(shown()[0]).toMatchObject({ state: 'waits', place: 'to_issue', why: 'offer_off' });
  });

  it('WAITS tax invoice first: says the tax invoice waits', () => {
    open(waits('TO_ISSUE', 'TAX_INVOICE_FIRST'));
    expect(screen.getByRole('link', { name: 'The tax invoice waits in To issue' })).toBeInTheDocument();
  });

  it('WAITS Without document: the place is the link and it opens the bucket', async () => {
    const user = open(waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'));
    const link = screen.getByRole('link', { name: 'Kept in Without document' });
    expect(link).toHaveAttribute('href', `/p/${PROFILE}/documents/issued?withoutDocument=1`);
    // No router around it here: the link falls back to a plain address change, and the drawer closes first.
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    await user.click(link);
    expect(onDone).toHaveBeenCalledOnce();
    expect(acted()[0]).toEqual({ action: 'open_place', path: 'settle', preference: 'payment_request_first' });
  });

  it('WAITS held or refused: the place and MUT-1952 refusal message, the existing line for an unmapped code', () => {
    open(waits('TO_ISSUE', 'FAILED', 'ALLOCATION_NUMBER_REQUIRED'));
    expect(screen.getByRole('link', { name: 'Waits in To issue' })).toBeInTheDocument();
    expect(screen.getByText(/allocation number/i)).toBeInTheDocument();
  });

  it('NEEDS_CUSTOMER (MUT-1956, option A): one action, Choose a client, which hands over to the issue drawer', async () => {
    const onChooseCustomer = vi.fn();
    const user = open({ ...base, state: 'NEEDS_CUSTOMER', canSkip: true }, { onChooseCustomer });
    expect(screen.queryByRole('combobox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Choose a client' }));
    expect(onChooseCustomer).toHaveBeenCalledTimes(1);
    expect(acted()[0]).toMatchObject({ action: 'choose_customer' });
    expect(shown()[0]).toMatchObject({ state: 'needs_customer' });
  });

  it('NONE shows no card at all', () => {
    open(base);
    expect(screen.queryByTestId('next-step')).not.toBeInTheDocument();
    expect(shown()).toEqual([]);
  });

  it('the footer has one Close: the money is saved, nothing to cancel', async () => {
    const user = open(ISSUED);
    await user.click(screen.getByTestId('next-step-done'));
    expect(onDone).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });
});
