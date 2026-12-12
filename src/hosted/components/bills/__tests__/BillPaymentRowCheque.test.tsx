import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../Toast';
import { BillPaymentRow, type PaymentCheques } from '../BillPaymentRow';
import type { BillDetail, HostedProfile } from '../../../api/client';

/** MUT-1827 (AC6): a CHEQUE payment's row shows the cheque's photo; one saved without details offers Add cheque details. */

vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

const PROFILE = { id: 'org-1', name: 'Firm', role: 'OWNER', timezone: 'Asia/Jerusalem' } as unknown as HostedProfile;
const PAYMENT = { billPaymentId: 'bp1', number: 'BP-1', paidOn: '2026-12-01', method: 'CHEQUE', amount: '100.00', status: 'POSTED' } as unknown as BillDetail['payments'][number];
const cheque = { id: 'c1', number: '004812', maturityOn: '2026-12-20', state: 'ISSUED', stateOn: '2026-12-01', imageFileId: 'img-1' } as unknown as NonNullable<Extract<PaymentCheques, { ready: true }>['cheque']>;

function mount(cheques: PaymentCheques) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <ToastProvider>
          <ul>
            <BillPaymentRow profile={PROFILE} payment={PAYMENT} currency="ILS" canWrite onReversed={vi.fn()} onReread={vi.fn()} cheques={cheques} />
          </ul>
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://portal.test');
      if (url.pathname === '/v1/attachments/img-1/download') return new Response(JSON.stringify({ url: 'https://files.test/img-1.jpg', expiresAt: '2026-12-12T13:00:00Z', filename: 'cheque.jpg', mimeType: 'image/jpeg' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('BillPaymentRow cheque', () => {
  it('shows the cheque photo as a thumbnail that opens it in a new tab', async () => {
    mount({ ready: true, cheque, version: 2 });
    const thumb = await screen.findByTestId('cheque-thumb');
    expect(thumb).toHaveAttribute('href', 'https://files.test/img-1.jpg');
    expect(thumb).toHaveAttribute('target', '_blank');
    expect(thumb.querySelector('img')).toHaveAttribute('src', 'https://files.test/img-1.jpg');
    expect(screen.queryByTestId('cheque-add-details')).toBeNull();
  });

  it('shows no thumbnail for a cheque with no photo, and offers Add cheque details for a payment with no cheque', async () => {
    const user = userEvent.setup();
    mount({ ready: true, cheque: { ...cheque, imageFileId: null }, version: 2 });
    expect(await screen.findByTestId('bill-payment-cheque')).toBeInTheDocument();
    expect(screen.queryByTestId('cheque-thumb')).toBeNull();
    document.body.innerHTML = '';
    mount({ ready: true, cheque: null, version: 2 });
    await user.click(await screen.findByTestId('cheque-add-details'));
    expect(screen.getByTestId('bill-payment-cheque-add')).toBeInTheDocument();
  });
});
