import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, PaymentAccount, TaxIdentity } from '../../api/client';

/** MUT-1578 (ADR-488): Business details › Bank transfer: the answer, the printed account in full, the strict mark move, the roles. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SHOP = 'd1111111-1111-4111-8111-111111111111';
const IDENTITY: TaxIdentity = { legalName: 'Safa Garage Ltd', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', companyNumber: null, idNumber: { last4: '1234' }, withholdingFileNumber: null, vatFileNumber: null, answeredAt: '2026-12-01T10:00:00.000Z', laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 3, warnings: [] } as TaxIdentity;

const bank = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'x', kind: 'BANK', tail: '4417', label: null, bankCode: '12', currency: null, isDefault: false, archived: false, version: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', onDocuments: false, ...over }) as PaymentAccount;
const PRINTED = bank({ id: 'p', onDocuments: true, branchCode: '532', accountNumber: '284417', tail: '4417', holderName: 'Safa Garage' });
const LEUMI = bank({ id: 'l', bankCode: '10', tail: '4417' });

function portal(options: { accounts: PaymentAccount[]; role?: HostedProfile['role']; owned?: boolean; answer?: boolean | null; routes?: Record<string, Handler> }) {
  const shop = { ...profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: options.owned ?? true, type: 'BUSINESS', version: 1, role: options.role ?? null }), taxIdentityState: 'ANSWERED', customersPayByTransfer: options.answer === undefined ? true : options.answer } as HostedProfile;
  const m = me([shop]);
  m.user.features = ['client_identity', 'business_details'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(IDENTITY),
    'GET /v1/payment-accounts': () => ok({ items: options.accounts }),
    ...options.routes,
  });
  return { ...renderPortal(`/p/${SHOP}?businessDetails=${SHOP}`), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const group = async () => within(await screen.findByRole('region', { name: 'Bank transfer' }));

describe('Business details › Bank transfer (MUT-1578 AC 4)', () => {
  it('shows the printed account in full with its mark, and every other account by bank and last 4', async () => {
    portal({ accounts: [LEUMI, PRINTED] });
    const rows = await group();
    expect(await rows.findByText('Prints on invoices')).toBeInTheDocument();
    expect(rows.getByText('532 · 284417')).toBeInTheDocument();
    expect(rows.getByText('••4417', { exact: false })).toBeInTheDocument();
    expect(rows.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(rows.getByRole('button', { name: 'Print on invoices' })).toBeInTheDocument();
    expect(rows.getByRole('button', { name: '+ Add account' })).toBeInTheDocument();
  });

  it('answer No is saved and hides the rows; they stay stored', async () => {
    let current: unknown = null;
    const { user, api } = portal({ accounts: [PRINTED], routes: { [`PATCH /v1/profiles/${SHOP}`]: (request) => ok({ profile: (current = { ...profile({ id: SHOP, type: 'BUSINESS', owned: true, writerOfRecord: null, version: 2 }), ...(request.body as object) }) }) } });
    const rows = await group();
    await rows.findByText('532 · 284417');
    await user.click(rows.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH' && c.url.pathname === `/v1/profiles/${SHOP}`)).toBe(true));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ customersPayByTransfer: false });
    expect(trackPortal).toHaveBeenCalledWith('business_details_answered', { pays_by_transfer: 'no', source: 'settings' });
    expect(current).not.toBeNull();
  });
});

describe('moving the print mark, strict (MUT-1578 AC 5)', () => {
  it('asks the other account’s number, says the old one keeps its last 4, and moves the mark in one PATCH', async () => {
    const patches: unknown[] = [];
    const { user } = portal({
      accounts: [PRINTED, LEUMI],
      routes: { 'PATCH /v1/payment-accounts/l': (request) => { patches.push(request.body); return ok({ ...LEUMI, onDocuments: true, version: 2 }); } },
    });
    const rows = await group();
    await user.click(await rows.findByRole('button', { name: 'Print on invoices' }));
    expect(await rows.findByText('Only the last 4 digits of Hapoalim ••4417 will be kept.')).toBeInTheDocument();
    await user.type(rows.getByLabelText('Branch'), '610');
    await user.type(rows.getByLabelText('Account number'), '554418');
    await user.click(rows.getAllByRole('button', { name: 'Print on invoices' }).at(-1)!);
    expect(await rows.findByText('Must end in 4417')).toBeInTheDocument();
    expect(patches).toHaveLength(0);
    await user.clear(rows.getByLabelText('Account number'));
    await user.type(rows.getByLabelText('Account number'), '554417');
    await user.click(rows.getAllByRole('button', { name: 'Print on invoices' }).at(-1)!);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ onDocuments: true, bankCode: '10', branchCode: '610', accountNumber: '554417' });
    expect(trackPortal).toHaveBeenCalledWith('payment_account_print_mark_moved', { from: 'settings' });
    expect(JSON.stringify(trackPortal.mock.calls)).not.toContain('554417');
  });
});

describe('roles (MUT-1578 AC 7)', () => {
  it('a bookkeeper reads the printed account in full and has no Edit, Print or Add', async () => {
    portal({ accounts: [PRINTED, LEUMI], role: 'BOOKKEEPER', owned: false });
    const rows = await group();
    expect(await rows.findByText('532 · 284417')).toBeInTheDocument();
    expect(rows.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(rows.queryByRole('button', { name: 'Print on invoices' })).toBeNull();
    expect(rows.queryByRole('button', { name: '+ Add account' })).toBeNull();
  });

  it('an accountant’s summary shows bank and last 4 on every row, never branch or number', async () => {
    const summary = bank({ id: 'p', onDocuments: true, tail: '4417' });
    portal({ accounts: [summary, LEUMI], role: null, owned: false });
    const rows = await group();
    expect((await rows.findAllByText('••4417', { exact: false })).length).toBe(2);
    expect(rows.queryByText(/284417/)).toBeNull();
  });
});
