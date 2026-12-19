import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup, PaymentAccount } from '../../api/client';
import { fail } from '../../__tests__/harness';

/** MUT-1695 (contract 2.99.0): document_issued and document_issue_refused from the issue drawer. Closed lists only. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const bank = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'x', kind: 'BANK', tail: '4417', label: null, bankCode: '12', currency: null, isDefault: false, archived: false, version: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', onDocuments: false, ...over }) as PaymentAccount;
const PRINTED = bank({ id: 'p', onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Studio', isDefault: true });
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

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());


describe('the pilot read events at issue (MUT-1695)', () => {
  it('document_issued carries the type, whether an order number was on it, and where the allocation number came from, nothing else', async () => {
    const { user } = portal({
      accounts: [PRINTED],
      routes: { 'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), docType: 'TAX_INVOICE', allocationSource: 'API' }, 201) },
    });
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issued', { doc_type: 'tax_invoice', has_order_ref: false, allocation: 'api', allocation_skipped: 'none', buyer_step: 'chosen' }));
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'document_issue_refused')).toHaveLength(0);
  });

  it('a refusal counts once with its reason from the closed list, and an unlisted reason is other', async () => {
    let reason = 'ALLOCATION_NUMBER_REQUIRED';
    const { user } = portal({ accounts: [PRINTED], routes: { 'POST /v1/issued-documents': () => fail(422, 'VALIDATION_FAILED', { reason }) } });
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issue_refused', { doc_type: 'tax_invoice', code: 'allocation_number_required' }));
    reason = 'SOMETHING_NEW';
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issue_refused', { doc_type: 'tax_invoice', code: 'other' }));
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'document_issued')).toHaveLength(0);
  });
});
