import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { me, ok, profile, stubApi, type Handler } from '../../../__tests__/harness';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { MeProvider } from '../../../session/me';
import type { HostedProfile, PaymentAccount } from '../../../api/client';
import { BankDetailsSwitch } from '../BankDetailsSwitch';

/** MUT-2809: "Show my bank details on the invoice" in the invoicing setup. Invented numbers. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const SHOP = 'd1111111-1111-4111-8111-111111111111';
const bank = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'x', kind: 'BANK', tail: '4417', label: null, bankCode: '12', currency: null, isDefault: false, archived: false, version: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', onDocuments: false, ...over }) as PaymentAccount;
const PRINTED = bank({ id: 'p', onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Safa Garage' });
const LEUMI = bank({ id: 'l', bankCode: '10', tail: '8820' });
const CARD = bank({ id: 'c', kind: 'CARD', tail: '9020' });

function mount(accounts: PaymentAccount[], answer: boolean | null, routes: Record<string, Handler> = {}) {
  const shop = { ...profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 }), customersPayByTransfer: answer } as HostedProfile;
  const session = me([shop]);
  session.user.features = ['business_details'];
  const api = stubApi({
    'GET /v1/payment-accounts': () => ok({ items: accounts }),
    [`PATCH /v1/profiles/${SHOP}`]: () => ok({ profile: shop }),
    'GET /v1/me': () => ok(session),
    ...routes,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MeProvider me={session}>
          <BankDetailsSwitch profile={shop} />
        </MeProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  const answers = () => api.calls.filter((c) => c.method === 'PATCH' && c.url.pathname === `/v1/profiles/${SHOP}`).map((c) => c.body);
  return { user: userEvent.setup(), api, answers };
}
const theSwitch = () => screen.findByRole('switch', { name: 'Show my bank details on the invoice' });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the invoicing setup’s bank details switch (MUT-2809)', () => {
  it('on: lists bank accounts only, the printed one in full with its mark; off saves only the answer', async () => {
    const { user, api, answers } = mount([LEUMI, PRINTED, CARD], true);
    expect(await theSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('532 · 284417')).toBeInTheDocument();
    expect(screen.getByText('Prints on invoices')).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByText(/9020/)).toBeNull();
    await user.click(await theSwitch());
    await waitFor(() => expect(answers()).toEqual([{ customersPayByTransfer: false }]));
    expect(api.calls.filter((c) => c.url.pathname.startsWith('/v1/payment-accounts') && c.method !== 'GET')).toEqual([]);
  });

  it('off with a printed account: on again saves the answer at once and asks nothing', async () => {
    const { user, answers } = mount([PRINTED], false);
    expect(await theSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(await theSwitch());
    await waitFor(() => expect(answers()).toEqual([{ customersPayByTransfer: true }]));
    expect(screen.queryByLabelText('Account number')).toBeNull();
  });

  it('nothing is saved until an account is chosen; choosing asks its number, then marks it and saves the answer', async () => {
    const patches: unknown[] = [];
    const { user, answers } = mount([LEUMI], null, { 'PATCH /v1/payment-accounts/l': (request) => { patches.push(request.body); return ok({ ...LEUMI, onDocuments: true, version: 2 }); } });
    await user.click(await theSwitch());
    expect(answers()).toEqual([]);
    await user.click(screen.getByRole('radio'));
    await user.type(screen.getByLabelText('Branch'), '610');
    await user.type(screen.getByLabelText('Account number'), '558820');
    await user.click(screen.getByRole('button', { name: 'Print on invoices' }));
    await waitFor(() => expect(answers()).toEqual([{ customersPayByTransfer: true }]));
    expect(patches[0]).toMatchObject({ onDocuments: true, branchCode: '610', accountNumber: '558820' });
    expect(JSON.stringify(trackPortal.mock.calls)).not.toContain('558820');
  });

  it('with no bank account, on opens the add form, and Cancel turns it off again', async () => {
    const { user, answers } = mount([], null);
    await user.click(await theSwitch());
    expect(screen.getByLabelText('Account number')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await theSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(answers()).toEqual([]);
  });

  it('exactly one account is checked: the one being chosen, and the printed one again on a press back or Cancel', async () => {
    const { user, answers } = mount([PRINTED, LEUMI], true);
    await theSwitch();
    const [printed, other] = screen.getAllByRole('radio') as [HTMLElement, HTMLElement];
    const checked = () => screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).checked);
    await user.click(other);
    expect(checked()).toEqual([false, true]);
    await user.click(printed);
    expect(screen.queryByLabelText('Account number')).toBeNull();
    expect(checked()).toEqual([true, false]);
    await user.click(other);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(checked()).toEqual([true, false]);
    expect(answers()).toEqual([]);
  });

  it('unanswered with a printed account reads on', async () => {
    mount([PRINTED], null);
    expect(await theSwitch()).toHaveAttribute('aria-checked', 'true');
  });
});
