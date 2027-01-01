import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError, type ReceiptEmail, type ReceiptEmailArrival, type ReceiptEmailSender } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MeProvider } from '../../session/me';
import { me, profile } from '../../__tests__/harness';
import { ToastProvider } from '../Toast';
import { ReceiptEmailDrawer } from '../ReceiptEmailDrawer';

const mocks = vi.hoisted(() => ({
  receiptEmail: vi.fn(),
  arrivals: vi.fn(),
  add: vi.fn(),
  resend: vi.fn(),
  move: vi.fn(),
  remove: vi.fn(),
  openBilling: vi.fn(),
  setEnabled: vi.fn(),
}));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return {
    ...real,
    api: {
      ...real.api,
      receiptEmail: mocks.receiptEmail,
      receiptEmailArrivals: mocks.arrivals,
      addReceiptEmailSender: mocks.add,
      resendReceiptEmailSender: mocks.resend,
      moveReceiptEmailSender: mocks.move,
      removeReceiptEmailSender: mocks.remove,
      setReceiptEmailEnabled: mocks.setEnabled,
    },
  };
});
vi.mock('../../shell/AccountDrawers', () => ({ useAccountDrawers: () => ({ openBilling: mocks.openBilling, openEmailReceipts: vi.fn() }) }));

const PROFILE_A = '22222222-2222-4222-8222-222222222222';
const state = (over: Partial<ReceiptEmail> = {}): ReceiptEmail => ({
  address: 'receipts@mtb3a.cloud',
  senders: [],
  maxSenders: 10,
  available: true,
  month: { used: 12, cap: 50, resetsOn: '2027-01-01' },
  lastReceivedAt: '2026-12-02T10:00:00.000Z',
  gmailConfirmations: [],
  introSeen: false,
  enabled: true,
  ...over,
});
const sender = (over: Partial<ReceiptEmailSender> = {}): ReceiptEmailSender => ({
  id: '11111111-1111-4111-8111-111111111111',
  email: 'shop@example.com',
  profileId: PROFILE_A,
  status: 'verified',
  pausedReason: null,
  verifiedAt: '2026-12-01T10:00:00.000Z',
  isAccountEmail: false,
  mine: true,
  addedBy: null,
  ...over,
});
const arrival = (over: Partial<ReceiptEmailArrival> = {}): ReceiptEmailArrival => ({
  id: '33333333-3333-4333-8333-333333333333',
  receivedAt: '2026-12-02T10:00:00.000Z',
  subject: 'Your order',
  outcome: 'to_review',
  mode: 'manual',
  profileId: PROFILE_A,
  receiptIds: [],
  ignored: 0,
  releasesOn: null,
  ...over,
});

function show(props: { profileId?: string; language?: 'en' | 'ar' } = {}) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, props.language ?? 'en');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onClose = vi.fn();
  const wrap = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={me([profile({ id: PROFILE_A, name: 'Studio', owned: true })])}>
          <ToastProvider>{children}</ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>
  );
  render(<ReceiptEmailDrawer onClose={onClose} profileId={props.profileId} profileName={props.profileId ? 'Client Ltd' : undefined} />, { wrapper: wrap });
  return { onClose, queryClient };
}

beforeEach(() => {
  localStorage.clear();
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.arrivals.mockResolvedValue({ arrivals: [] });
});

/** MUT-1075 (epic MUT-1067): the drawer behind the Receipts strip. */
describe('ReceiptEmailDrawer', () => {
  it('shows the address with Copy, your addresses with their status, and Recent emails', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ isAccountEmail: true, email: 'nour@firm.ps' }), sender({ id: 'p', email: 'late@example.com', status: 'pending' })] }));
    mocks.arrivals.mockResolvedValue({ arrivals: [arrival(), arrival({ id: 'h', subject: 'Held one', outcome: 'held', releasesOn: '2027-01-01' })] });
    show();
    expect(await screen.findByDisplayValue('receipts@mtb3a.cloud')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByText('nour@firm.ps')).toBeInTheDocument();
    expect(screen.getByText('Account email')).toBeInTheDocument();
    expect(screen.getByText('Waiting for confirmation')).toBeInTheDocument();
    expect(screen.getAllByText('Verify this address first, then resend from Gmail.')).toHaveLength(1);
    expect(await screen.findByText('Your order')).toBeInTheDocument();
    expect(screen.getByText('To review')).toBeInTheDocument();
    expect(screen.getByText(/Held until/)).toBeInTheDocument();
  });

  it('MUT-1141: has the account switch with the email-in icon in its header; flipping it sends the new state and rolls back on a refusal', async () => {
    mocks.receiptEmail.mockResolvedValue(state());
    mocks.setEnabled.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'x')).mockResolvedValue({ enabled: false });
    show();
    const toggle = await screen.findByRole('switch', { name: 'Receive by email' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(document.querySelector('.drawer-title-icon [data-part="envelope"]')).not.toBeNull();
    await userEvent.click(toggle);
    await waitFor(() => expect(mocks.setEnabled).toHaveBeenCalledWith(false));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t send.');
    expect(screen.getByRole('switch', { name: 'Receive by email' })).toHaveAttribute('aria-checked', 'true');
    mocks.receiptEmail.mockResolvedValue(state({ enabled: false }));
    await userEvent.click(screen.getByRole('switch', { name: 'Receive by email' }));
    await waitFor(() => expect(mocks.setEnabled).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Receive by email' })).toHaveAttribute('aria-checked', 'false'));
  });

  it('MUT-1141: an accountant\'s client view has no account switch', async () => {
    mocks.receiptEmail.mockResolvedValue(state());
    show({ profileId: PROFILE_A });
    await screen.findByDisplayValue('receipts@mtb3a.cloud');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('shows only the Starter line and See plans on Starter', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ available: false, month: { used: 0, cap: 0, resetsOn: '2027-01-01' } }));
    const { onClose } = show();
    expect(await screen.findByText('On paid plans')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('receipts@mtb3a.cloud')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'See plans' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('adds an address: checks the shape, sends the link, then says where it went', async () => {
    mocks.receiptEmail.mockResolvedValue(state());
    mocks.add.mockResolvedValue(sender({ status: 'pending', email: 'new@example.com' }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Add address' }));
    await userEvent.type(screen.getByLabelText('Email'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Check the address.');
    expect(mocks.add).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('Email'));
    await userEvent.type(screen.getByLabelText('Email'), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalledWith({ email: 'new@example.com', profileId: PROFILE_A }, expect.any(String)));
    expect(await screen.findByText('Link sent to new@example.com')).toBeInTheDocument();
  });

  it('says in use when the address belongs to another account, without naming it', async () => {
    mocks.receiptEmail.mockResolvedValue(state());
    mocks.add.mockRejectedValue(new ApiError(409, 'SENDER_TAKEN', 'taken'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Add address' }));
    await userEvent.type(screen.getByLabelText('Email'), 'taken@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This address is already on another account.');
  });

  it('refuses an address already on your list before asking the server', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ email: 'Shop@Example.com' })] }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Add address' }));
    await userEvent.type(screen.getByLabelText('Email'), 'shop@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Already on your list.');
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it('an address paused when access ended reads Paused once they are back, and adding it again switches it on with no link', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ email: 'shop@example.com', status: 'paused', pausedReason: 'no_access' })] }));
    mocks.add.mockResolvedValue(sender({ email: 'shop@example.com', status: 'verified' }));
    show();
    expect(await screen.findByText('Paused')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add address' }));
    await userEvent.type(screen.getByLabelText('Email'), 'shop@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalled());
    expect(screen.queryByText('Link sent to shop@example.com')).toBeNull();
  });

  it('resends a link for a pending address and says when the limit is hit', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ status: 'expired' })] }));
    mocks.resend.mockRejectedValue(new ApiError(429, 'RATE_LIMITED', 'slow down'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Resend link' }));
    expect(await screen.findByText('Try again shortly')).toBeInTheDocument();
  });

  it('removes an address after its Undo toast, and Undo keeps it', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender()] }));
    mocks.remove.mockResolvedValue(undefined);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show();
      const row = (await screen.findByText('shop@example.com')).closest('li')!;
      await userEvent.click(within(row).getByRole('button', { name: 'Remove' }));
      expect(screen.queryByText('shop@example.com')).not.toBeInTheDocument();
      expect(mocks.remove).not.toHaveBeenCalled();
      await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      expect(await screen.findByText('shop@example.com')).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(7000);
      });
      expect(mocks.remove).not.toHaveBeenCalled();
      // And without Undo it is sent once the toast runs out.
      const again = (await screen.findByText('shop@example.com')).closest('li')!;
      await userEvent.click(within(again).getByRole('button', { name: 'Remove' }));
      await act(async () => {
        vi.advanceTimersByTime(7000);
      });
      expect(mocks.remove).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never offers to remove the account email', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ isAccountEmail: true, email: 'nour@firm.ps' })] }));
    show();
    const row = (await screen.findByText('nour@firm.ps')).closest('li')!;
    expect(within(row).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it("an accountant's view fixes the profile and shows no Recent emails or picker", async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ email: 'acct@firm.ps' })] }));
    mocks.add.mockResolvedValue(sender({ status: 'pending' }));
    show({ profileId: PROFILE_A });
    expect(await screen.findByRole('heading', { name: 'Addresses for Client Ltd' })).toBeInTheDocument();
    expect(mocks.receiptEmail).toHaveBeenCalledWith(PROFILE_A, expect.anything());
    await userEvent.click(await screen.findByRole('button', { name: 'Add address' }));
    expect(screen.queryByText('Recent emails')).not.toBeInTheDocument();
    expect(mocks.arrivals).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Profile')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'second@firm.ps');
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalledWith({ email: 'second@firm.ps', profileId: PROFILE_A }, expect.any(String)));
  });

  it("an owner sees an accountant's address with who added it", async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ mine: false, addedBy: { name: 'Rana' }, email: 'rana@firm.ps' })] }));
    show();
    expect(await screen.findByText('Added by Rana')).toBeInTheDocument();
  });

  it('reads in Arabic', async () => {
    mocks.receiptEmail.mockResolvedValue(state({ senders: [sender({ status: 'pending' })] }));
    show({ language: 'ar' });
    expect(await screen.findByText('بانتظار التأكيد')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'عناوينك' })).toBeInTheDocument();
  });

  it("shows Gmail's confirmation request with a link out", async () => {
    mocks.receiptEmail.mockResolvedValue(state({ gmailConfirmations: [{ email: 'me@gmail.com', code: '123', url: 'https://mail-settings.google.com/confirm', expiresAt: '2026-12-09T00:00:00.000Z' }] }));
    show();
    const link = await screen.findByRole('link', { name: /Confirm in Gmail/ });
    expect(link).toHaveAttribute('href', 'https://mail-settings.google.com/confirm');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
});
