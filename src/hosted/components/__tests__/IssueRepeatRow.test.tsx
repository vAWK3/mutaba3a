import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-2219 (gaps): the Repeat row inside the issue drawer. A repeat set there makes the schedule from the new document once it is
 * issued; without one nothing is created; off, the row is not there.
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

async function fill(user: ReturnType<typeof renderPortal>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Issue document' }));
  const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
  await waitFor(() => expect(drawer.getAllByRole('radio').length).toBeGreaterThan(0));
  await pickClient(user, drawer, 'Acme');
  await user.type(drawer.getByLabelText('Description'), 'Work');
  await user.type(drawer.getByLabelText('Price'), '100');
  return drawer;
}

describe('the Repeat row in the issue drawer (MUT-2219 gaps)', () => {
  it('sets a repeat while issuing: the schedule is made from the new document after it is issued', async () => {
    const posts: Record<string, unknown>[] = [];
    const { user } = portal({ features: ['issue_first', 'repeat_documents'], routes: { 'POST /v1/repeat-schedules': (r) => { posts.push(r.body as Record<string, unknown>); return ok({}, 201); } } });
    const drawer = await fill(user);
    expect(drawer.getByTestId('issue-repeat-row')).toHaveTextContent('Doesn\u2019t repeat');
    await user.click(drawer.getByTestId('issue-repeat-row'));
    await user.selectOptions(drawer.getByLabelText('Every'), '3');
    await user.click(drawer.getByTestId('issue-repeat-save'));
    expect(drawer.getByTestId('issue-repeat-row')).toHaveTextContent('Every 3 months');
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(posts[0]).toMatchObject({ fromDocumentId: 'doc-1', interval: 3, day: 1, end: { kind: 'none' } }));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_set', { interval: 3, from: 'issue', end: 'none' });
  });

  it('with no repeat set, issuing makes no schedule', async () => {
    const posts: unknown[] = [];
    const { user } = portal({ features: ['issue_first', 'repeat_documents'], routes: { 'POST /v1/repeat-schedules': (r) => { posts.push(r.body); return ok({}, 201); } } });
    const drawer = await fill(user);
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.anything()));
    expect(posts).toEqual([]);
  });

  it('is not there while repeating is off', async () => {
    const { user } = portal();
    const drawer = await fill(user);
    expect(drawer.queryByTestId('issue-repeat-row')).not.toBeInTheDocument();
  });
});
