import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError, type ReceiptEmail } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { ReceiptEmailStrip } from '../ReceiptEmailStrip';

const mocks = vi.hoisted(() => ({ receiptEmail: vi.fn(), arrivals: vi.fn(), open: vi.fn(), introSeen: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, receiptEmail: mocks.receiptEmail, receiptEmailArrivals: mocks.arrivals, receiptEmailIntroSeen: mocks.introSeen } };
});
vi.mock('../../shell/AccountDrawers', () => ({ useAccountDrawers: () => ({ openEmailReceipts: mocks.open, openBilling: vi.fn() }) }));

const state = (over: Partial<ReceiptEmail> = {}): ReceiptEmail => ({
  address: 'receipts@inbox.mtb3a.com',
  senders: [],
  maxSenders: 10,
  available: true,
  month: { used: 12, cap: 50, resetsOn: '2027-01-01' },
  lastReceivedAt: new Date(2026, 11, 2, 12).toISOString(),
  gmailConfirmations: [],
  introSeen: false,
  enabled: true,
  ...over,
});

function show(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ReceiptEmailStrip />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.arrivals.mockResolvedValue({ arrivals: [] });
});

/** MUT-1075: the strip on Receipts. */
describe('ReceiptEmailStrip', () => {
  it('is a card with the promise until the first email arrives; it opens the drawer', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ lastReceivedAt: null }));
    show();
    const button = await screen.findByRole('button', { name: /Receipts by email, Just forward\., open/ });
    expect(screen.getByText('Lands in To review.')).toBeInTheDocument();
    await userEvent.click(button);
    expect(mocks.open).toHaveBeenCalled();
  });

  it('has a close that dismisses the card on the server and collapses it to the line', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ lastReceivedAt: null }));
    mocks.introSeen.mockResolvedValue({ introSeen: true });
    show();
    await screen.findByText('Lands in To review.');
    mocks.receiptEmail.mockResolvedValue(state({ lastReceivedAt: null, introSeen: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(mocks.introSeen).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('12 of 50 this month')).toBeInTheDocument();
    expect(screen.queryByText('Lands in To review.')).not.toBeInTheDocument();
  });

  it('shows the card only while it was not dismissed, on any device', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ lastReceivedAt: null, introSeen: true }));
    show();
    expect(await screen.findByText('12 of 50 this month')).toBeInTheDocument();
    expect(document.querySelector('[data-strip="card"]')).toBeNull();
  });

  it('is one line with the last email and this month’s count afterwards, numbers from the API', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ month: { used: 7, cap: 200, resetsOn: '2027-01-01' } }));
    show();
    expect(await screen.findByText(/Last received .* · 7 of 200 this month/)).toBeInTheDocument();
    expect(document.querySelector('[data-strip="line"]')).not.toBeNull();
  });

  it('turns butter near the cap and says it is reached at the cap, with the renewal day', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ month: { used: 45, cap: 50, resetsOn: '2027-01-01' } }));
    const { unmount } = show();
    await screen.findByText(/45 of 50/);
    expect(document.querySelector('[data-strip="near"]')).not.toBeNull();
    unmount();
    mocks.receiptEmail.mockResolvedValue(state({ month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }));
    show();
    expect(await screen.findByText(/This month’s limit is reached · renews/)).toBeInTheDocument();
  });

  it('MUT-1141: says Off when the account switched it off, with the email-in icon', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ enabled: false }));
    show();
    expect(await screen.findByText('Off')).toBeInTheDocument();
    expect(document.querySelector('[data-strip="off"] [data-part="envelope"]')).not.toBeNull();
  });

  it('counts held mail', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }));
    mocks.arrivals.mockResolvedValue({ arrivals: [{ id: 'a', receivedAt: '2026-12-02T10:00:00.000Z', subject: null, outcome: 'held', mode: 'manual', profileId: 'p', receiptIds: [], ignored: 0, releasesOn: '2027-01-01' }] });
    show();
    expect(await screen.findByText(/1 held until/)).toBeInTheDocument();
  });

  it('shows nothing on Starter, or where the feature is off for the person', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ available: false }));
    const { container, unmount } = show();
    await vi.waitFor(() => expect(mocks.receiptEmail).toHaveBeenCalled());
    expect(container.querySelector('.hp-email-strip')).toBeNull();
    unmount();
    mocks.receiptEmail.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not found'));
    const second = show();
    await vi.waitFor(() => expect(mocks.receiptEmail).toHaveBeenCalledTimes(2));
    expect(second.container.querySelector('.hp-email-strip')).toBeNull();
  });

  it('reads in Arabic', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ lastReceivedAt: null }));
    show('ar');
    expect(await screen.findByText('يصل إلى «للمراجعة».')).toBeInTheDocument();
  });
});
