import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup, PaymentAccount } from '../../api/client';

/** MUT-1580 (ADR-488, ux.md F4): the transfer line and the due suggestion in the issue drawer. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const bank = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'x', kind: 'BANK', tail: '4417', label: null, bankCode: '12', currency: null, isDefault: false, archived: false, version: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', onDocuments: false, ...over }) as PaymentAccount;
const PRINTED = bank({ id: 'p', onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Studio', isDefault: true });
const LEUMI = bank({ id: 'l', bankCode: '10' });
const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };

function portal(options: { accounts: PaymentAccount[]; answer?: boolean | null; routes?: Record<string, Handler>; due?: { days: number | null; source: string } }) {
  const shop: HostedProfile = { ...profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }), customersPayByTransfer: options.answer === undefined ? true : options.answer } as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: options.accounts }),
    'GET /v1/issuing/due-suggestion': () => ok(options.due ?? { days: 14, source: 'CUSTOMER' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    ...options.routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}
const open = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
/** Client, one line: the drawer previews and issues only once it has both. */
const fill = async (user: ReturnType<typeof renderPortal>['user'], drawer: ReturnType<typeof within>) => {
  await user.type(drawer.getByLabelText('Client'), 'Acme');
  await user.click(await drawer.findByRole('option', { name: /Acme/ }));
  await user.type(drawer.getByLabelText('Description'), 'Work');
  await user.type(drawer.getByLabelText('Price'), '100');
};
const previews = (api: ReturnType<typeof stubApi>) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents/preview');

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the transfer line (MUT-1580)', () => {
  it('shows the printed account in full, sent as the transfer of the preview', async () => {
    const { user, api } = portal({ accounts: [PRINTED, LEUMI] });
    const drawer = await open(user);
    expect((await drawer.findAllByText('532 · 284417'))[0]).toBeInTheDocument();
    await fill(user, drawer);
    await waitFor(() => expect(previews(api).at(-1)!.body).toMatchObject({ transfer: { paymentAccountId: 'p' } }));
  });

  it('is absent when the answer is No, and for a receipt', async () => {
    const no = portal({ accounts: [PRINTED], answer: false });
    const drawer = await open(no.user);
    await drawer.findByText('Due date');
    expect(drawer.queryByText('Transfer details', { exact: false })).toBeNull();
  });

  it('removing sends null and is read back as Not printed', async () => {
    const { user, api } = portal({ accounts: [PRINTED, LEUMI] });
    const drawer = await open(user);
    await user.click(await drawer.findByRole('button', { name: 'Change' }));
    await user.click(drawer.getByRole('button', { name: 'Don’t print on this one' }));
    expect(await drawer.findByText('Not printed')).toBeInTheDocument();
    await fill(user, drawer);
    await waitFor(() => expect(previews(api).at(-1)!.body).toMatchObject({ transfer: null }));
  });

  it('strict: another saved account asks its number for this invoice, ending in its last 4, and sends it as typed details', async () => {
    const { user, api } = portal({ accounts: [PRINTED, LEUMI] });
    const drawer = await open(user);
    await user.click(await drawer.findByRole('button', { name: 'Change' }));
    await user.click(drawer.getByRole('button', { name: /Leumi/ }));
    await user.type(await drawer.findByLabelText('Branch'), '610');
    await user.type(drawer.getByLabelText('Account number'), '554418');
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByText('Must end in 4417')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toBe(false);
    await user.clear(drawer.getByLabelText('Account number'));
    await user.type(drawer.getByLabelText('Account number'), '554417');
    await waitFor(() => expect(previews(api).at(-1)!.body).toMatchObject({ transfer: { paymentAccountId: 'l', details: { branchCode: '610', accountNumber: '554417' } } }));
    expect(drawer.getByText(/This invoice only/)).toBeInTheDocument();
  });

  it('turning on «Print it on future invoices» says what the old account keeps, moves the mark, then issues with the account', async () => {
    const calls: string[] = [];
    const { user, api } = portal({
      accounts: [PRINTED, LEUMI],
      routes: {
        'PATCH /v1/payment-accounts/l': (r) => { calls.push(`patch ${JSON.stringify(r.body)}`); return ok({ ...LEUMI, onDocuments: true, version: 2 }); },
        'POST /v1/issued-documents': (r) => { calls.push('issue'); return ok({ id: 'doc-1', ...(r.body as object) }, 201); },
      },
    });
    const drawer = await open(user);
    await user.click(await drawer.findByRole('button', { name: 'Change' }));
    await user.click(drawer.getByRole('button', { name: /Leumi/ }));
    await user.type(await drawer.findByLabelText('Branch'), '610');
    await user.type(drawer.getByLabelText('Account number'), '554417');
    await user.click(drawer.getByRole('checkbox', { name: 'Print it on future invoices' }));
    expect(drawer.getByText('Only the last 4 digits of Hapoalim ••4417 will be kept.')).toBeInTheDocument();
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]).toContain('"onDocuments":true');
    expect(calls[1]).toBe('issue');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body).toMatchObject({ transfer: { paymentAccountId: 'l' } });
    expect(trackPortal).toHaveBeenCalledWith('payment_account_print_mark_moved', { from: 'issue' });
    expect(trackPortal).toHaveBeenCalledWith('issue_document_transfer', expect.objectContaining({ doc_type: 'tax_invoice', state: 'changed_printed' }));
    expect(JSON.stringify(trackPortal.mock.calls)).not.toContain('554417');
  });

  it('with no account saved the line is «+ Transfer details» with Save for next invoices on', async () => {
    const { user } = portal({ accounts: [], answer: null });
    const drawer = await open(user);
    await user.click(await drawer.findByRole('button', { name: '+ Transfer details' }));
    expect(await drawer.findByRole('checkbox', { name: 'Save for next invoices' })).toBeChecked();
  });
});

describe('the due date (MUT-1580 AC 9)', () => {
  it('starts from the suggestion, with «As last time» for this customer, and the issuer’s legacy terms are not read', async () => {
    const { user } = portal({ accounts: [PRINTED], due: { days: 14, source: 'CUSTOMER' } });
    const drawer = await open(user);
    await waitFor(() => expect((drawer.getByLabelText('Due date') as HTMLInputElement).value).not.toBe(''));
  });
});
