import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Payment } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { me, profile, type StubRequest } from '../../__tests__/harness';
import { unnamedControls } from '../../__tests__/a11yNames';
import { MeProvider } from '../../session/me';
import { CUSTOMERS, PROJECTS, payment } from '../../pages/__tests__/fixtures';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ToastProvider } from '../Toast';
import { RedateDrawer } from '../RedateDrawer';

vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

/** MUT-2763: what was withheld at source, set, changed or removed on a payment already recorded. */
const P = 'c1111111-1111-4111-8111-111111111111';
const ME = 'd1111111-1111-4111-8111-111111111111';
const access = { payments: 'read-write', capture: 'read-write', expenses: 'read-write' } as const;
const BUSINESS = profile({ writerOfRecord: null, isPersonalDefault: false, owned: true, type: 'BUSINESS', access, income: { received: true, owed: true, customer: 'optional' }, timezone: 'Asia/Jerusalem' });
const paid = (o: Partial<Payment> = {}): Payment => ({ ...payment(P, 'PAY-2026-0007'), id: P, origin: 'capture', status: 'POSTED', capturedBy: { userId: ME, displayName: 'Me' }, receivedOn: '2026-10-05', amount: '3699.30', withheld: '0.00', withholdingPercent: null, notForInvoice: false, hasDocument: false, version: 3, ...o });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');

function open(record: Payment, { features = ['withholding_tax'], put = () => json({ reversed: record, payment: record }), p = BUSINESS } = {}) {
  const calls: StubRequest[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push({ method, url, headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    if (url.pathname === '/v1/customers') return json({ items: CUSTOMERS, nextCursor: null });
    if (url.pathname === '/v1/projects') return json({ items: PROJECTS, nextCursor: null });
    if (method === 'GET' && url.pathname === `/v1/payments/${P}`) return json(record);
    if (method === 'PUT') return put();
    return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'r' } }, 404);
  }));
  const person = me([p]);
  person.user.features = features;
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HostedLanguageProvider>
        <MeProvider me={person}>
          <ToastProvider>
            <RedateDrawer kind="payment" profile={p} id={P} userId={ME} onClose={onClose} onOpenPayment={vi.fn()} />
          </ToastProvider>
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onClose, user: userEvent.setup(), puts: () => calls.filter((c) => c.method === 'PUT') };
}
const openPane = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Withholding tax' }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.mocked(trackPortal).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('Withholding tax on a recorded payment (MUT-2763)', () => {
  it('AC2: raised from what reached the bank to the full amount, with the rest withheld, at the loaded version', async () => {
    const { user, puts, onClose } = open(paid());
    await openPane(user);
    const full = screen.getByLabelText('Full amount (ILS)');
    await user.clear(full);
    await user.type(full, '3894');
    await user.click(screen.getByRole('radio', { name: 'Amount' }));
    await user.type(screen.getByLabelText('Amount withheld'), '194.70');
    expect(strip(screen.getByTestId('withholding-received').textContent)).toBe('Collected ₪3,699.30');
    expect(unnamedControls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(puts()).toHaveLength(1);
    expect(puts()[0]!.body).toEqual({ amount: '3894.00', withholding: { amount: '194.70' } });
    expect(puts()[0]!.headers.get('If-Match')).toContain('3');
    expect(puts()[0]!.headers.get('Idempotency-Key')).toBeTruthy();
    expect(trackPortal).toHaveBeenCalledWith('payment_withholding_saved', { change: 'added', surface: 'portal' });
  });

  it('opens on what was withheld, and None removes it', async () => {
    const { user, puts, onClose } = open(paid({ amount: '3894.00', withheld: '194.70' }));
    expect(strip((await screen.findByTestId('payment-withheld')).textContent)).toBe('Withheld at source: ₪194.70');
    await openPane(user);
    expect((screen.getByLabelText('Amount withheld') as HTMLInputElement).value).toBe('194.70');
    await user.click(screen.getByRole('radio', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(puts()[0]!.body).toEqual({ withholding: null });
    expect(trackPortal).toHaveBeenCalledWith('payment_withholding_saved', { change: 'removed', surface: 'portal' });
  });

  it('all of the payment or more is refused before it is sent; nothing changed sends nothing', async () => {
    const { user, puts } = open(paid());
    await openPane(user);
    await user.click(screen.getByRole('radio', { name: 'Amount' }));
    await user.type(screen.getByLabelText('Amount withheld'), '3699.30');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter an amount above 0 and below the full amount')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Withholding tax' });
    expect(puts()).toEqual([]);
  });

  it('the same amount typed another way sends nothing, and a server that sees no change just goes back', async () => {
    const same = open(paid({ amount: '3894.00', withheld: '194.70' }));
    await openPane(same.user);
    const typed = screen.getByLabelText('Amount withheld');
    await same.user.clear(typed);
    await same.user.type(typed, '194.7');
    await same.user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Withholding tax' });
    expect(same.puts()).toEqual([]);
  });

  it('a closed month ends the attempt: Save after it is reopened goes out on a new key', async () => {
    let closed = true;
    const record = paid();
    const { user, puts, onClose } = open(record, {
      put: () => {
        if (!closed) return json({ reversed: record, payment: record });
        closed = false;
        return json({ error: { code: 'PERIOD_CLOSED', message: 'x', details: { month: '2026-10', closedThrough: '2026-10' }, requestId: 'r' } }, 409);
      },
    });
    await openPane(user);
    await user.click(screen.getByRole('radio', { name: '5%' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(puts()[1]!.headers.get('Idempotency-Key')).not.toBe(puts()[0]!.headers.get('Idempotency-Key'));
  });

  it('a receipt issued meanwhile keeps the sheet open and says so', async () => {
    const { user, onClose } = open(paid(), { put: () => json({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'HAS_DOCUMENT' }, requestId: 'r' } }, 409) });
    await openPane(user);
    await user.click(screen.getByRole('radio', { name: '5%' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/receipt/i)).toBeTruthy();
    expect(screen.getByLabelText('Full amount (ILS)')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['a receipt stands on it', paid({ hasDocument: true }), ['withholding_tax']],
    ['it is not for invoice', paid({ notForInvoice: true }), ['withholding_tax']],
    ['it has no client', paid({ customerId: null }), ['withholding_tax']],
    ['it is reversed', paid({ status: 'REVERSED', reversedAt: '2026-10-06T08:00:00Z', reversalReason: 'typo' }), ['withholding_tax']],
    ['withholding_tax is off', paid(), []],
  ] as const)('is not offered when %s', async (_why, record, features) => {
    open(record, { features: [...features] });
    await screen.findByText(/PAY-2026-0007/);
    expect(screen.queryByRole('button', { name: 'Withholding tax' })).toBeNull();
  });
});
