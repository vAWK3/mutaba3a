import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-2141 (epic MUT-2132, layout A): Issue document leads on Income and the client page, the type is the server's suggestion
 * for the client (chips, the allowed types from the rules), a tapped type stays when the client changes, and the starts and
 * changes are counted from the closed lists. Flag off, everything is as it was.
 */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const issuer = (dealerType: string) => ({ legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType, address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 });
const rules = (dealer: string, issues: string[], defaultType: string) => ({
  country: 'IL', live: true, rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' }, languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 }, vat: { perLineExemption: true }, documentTypes: [],
    dealerTypes: [{ value: dealer, labelKey: `IL.${dealer}`, issues, exemptFromVat: dealer === 'EXEMPT', defaultType, entryTypes: { owed: [], received: [] }, quoteTargets: [] }],
    clearance: null, vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
});
const LICENSED_TYPES = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE'];
const ACME = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };
const BETA = { id: 'c2222222-2222-4222-8222-222222222222', name: 'Beta', version: 1 };

function portal(options: { features?: string[]; dealer?: string; routes?: Record<string, Handler>; path?: string } = {}) {
  const dealer = options.dealer ?? 'LICENSED';
  const shop: HostedProfile = { ...profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false, isPersonalDefault: false, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false }, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } }) } as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', ...(options.features ?? ['issue_first'])];
  const asked: string[] = [];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(issuer(dealer)),
    'GET /v1/issuing/rules': () => ok(rules(dealer, dealer === 'EXEMPT' ? ['RECEIPT', 'PAYMENT_REQUEST'] : LICENSED_TYPES, dealer === 'EXEMPT' ? 'RECEIPT' : 'TAX_INVOICE')),
    'GET /v1/issuing/type-suggestion': (r) => {
      asked.push(String((r as { url?: URL }).url?.searchParams.get('customerId') ?? ''));
      return ok({ docType: 'PAYMENT_REQUEST', source: 'LAST_BY_BUSINESS' });
    },
    'GET /v1/customers': () => ok({ items: [ACME, BETA], nextCursor: null }),
    'GET /v1/customers/:id': (r) => ok(((r as { params?: { id?: string } }).params?.id === BETA.id ? BETA : ACME)),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), docType: (r.body as { docType: string }).docType, allocationSource: null }, 201),
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? `/p/${ORG_A}/owed`), api, asked };
}
const typeChips = (drawer: ReturnType<typeof within>) => drawer.getAllByRole('radio').map((r) => r.textContent);
const selected = (drawer: ReturnType<typeof within>) => drawer.getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent;
const pickClient = async (user: ReturnType<typeof renderPortal>['user'], drawer: ReturnType<typeof within>, name: string) => {
  const field = drawer.getByLabelText('Client');
  await user.clear(field);
  await user.type(field, name);
  await user.click(await drawer.findByRole('option', { name: new RegExp(name) }));
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('Income header (MUT-2141)', () => {
  it('leads with Issue document and Record without document when issue first is on', async () => {
    const { user } = portal();
    expect(await screen.findByRole('button', { name: 'Issue document' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record without document' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record without document' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('record_without_document_tapped', { from: 'income_header' });
  });

  it('is today\'s header with the flag off', async () => {
    portal({ features: [] });
    expect(await screen.findByRole('button', { name: 'Issue a document' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add income/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Record without document' })).not.toBeInTheDocument();
  });
});

describe('the issue drawer on the suggested type (MUT-2141)', () => {
  it('opens with the types of the business type as chips, the suggested one chosen, and counts the start once', async () => {
    const { user } = portal();
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(selected(drawer)).toBe('Transaction invoice'));
    expect(typeChips(drawer)).toEqual(['Tax invoice', 'Transaction invoice', 'Tax invoice/receipt', 'Receipt']);
    // The learned source says why, as the chip's name; a default would not.
    expect(drawer.getByRole('radio', { name: 'Transaction invoice, suggested: Your last document' })).toBeInTheDocument();
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'issue_document_started')).toEqual([['issue_document_started', { from: 'income_header', suggested_source: 'last_by_business' }]]);
  });

  it('an exempt dealer is never offered a tax invoice', async () => {
    const { user } = portal({ dealer: 'EXEMPT' });
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(typeChips(drawer)).toEqual(['Receipt', 'Transaction invoice']));
    expect(typeChips(drawer)).not.toContain('Tax invoice');
  });

  it('asks again when the client changes until a type is tapped, then keeps the tapped type', async () => {
    const { user, asked } = portal();
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(selected(drawer)).toBe('Transaction invoice'));
    await pickClient(user, drawer, 'Acme');
    await waitFor(() => expect(asked).toContain(ACME.id));
    await user.click(drawer.getByRole('radio', { name: 'Tax invoice/receipt' }));
    expect(selected(drawer)).toBe('Tax invoice/receipt');
    expect(trackPortal).toHaveBeenCalledWith('issue_type_changed', { suggested_type: 'payment_request', to_type: 'tax_invoice_receipt', type_source: 'last_by_business' });
    await pickClient(user, drawer, 'Beta');
    expect(selected(drawer)).toBe('Tax invoice/receipt');
  });

  it('stays on the default with no banner when the suggestion fails, and counts none', async () => {
    const { user } = portal({ routes: { 'GET /v1/issuing/type-suggestion': () => fail(500, 'INTERNAL') } });
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('issue_document_started', { from: 'income_header', suggested_source: 'none' }));
    expect(selected(drawer)).toBe('Tax invoice');
    expect(drawer.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('counts how the type and the client were set when it issues', async () => {
    const { user } = portal();
    await user.click(await screen.findByRole('button', { name: 'Issue document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(selected(drawer)).toBe('Transaction invoice'));
    await pickClient(user, drawer, 'Acme');
    await user.type(drawer.getByLabelText('Description'), 'Work');
    await user.type(drawer.getByLabelText('Price'), '100');
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() =>
      expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ doc_type: 'payment_request', type_source: 'last_by_business', type_kept: true, suggested_type: 'payment_request', buyer_step: 'chosen' })),
    );
  });
});
