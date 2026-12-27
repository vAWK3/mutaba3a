import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { DocumentsDue, DueItem, IssuingSetup } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CUSTOMERS, C1, page } from './fixtures';

/**
 * MUT-1956 (ADR-558, option A): money received asks for the customer first. A Received with no client waits in To issue
 * under No client (no Issue all); its row opens the issue drawer on the customer step: choose a client (then Add the
 * client to the income, which Issue waits for) or Skip (a private sale) where the type allows it. A standalone receipt
 * asks too; a tax invoice has no Skip.
 */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false, access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
const ME = ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing'] } }))(me([OWN]));
const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: true, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';
const E3 = 'e0000000-0000-4000-8000-000000000003';

const item = (id: string, over: Partial<DueItem> = {}): DueItem => ({
  kind: 'TAX_INVOICE_RECEIPT',
  entry: { kind: 'received', id, number: `PAY-2026-${id.slice(-4)}` },
  customerId: C1,
  amount: '2000.00',
  currency: 'ILS',
  date: '2026-12-18',
  issuable: true,
  action: 'ISSUE',
  reason: null,
  appliesToDocumentId: null,
  shareOf: null,
  ...over,
});

const DUE: DocumentsDue = {
  view: 'to-issue',
  groups: [
    { customerId: null, items: [item(E1, { customerId: null, issuable: false, reason: 'NEEDS_CUSTOMER' })], issueAll: 0 },
    { customerId: C1, items: [item(E2, { amount: '900.00' })], issueAll: 1 },
    // MUT-1956 (S3b): a sale the person pressed Skip for waits as a private sale, issuable.
    { customerId: null, privateSale: true, items: [item(E3, { customerId: null, amount: '350.00', privateSale: true })], issueAll: 1 },
  ],
  counts: { total: 3, byKind: { TAX_INVOICE_RECEIPT: 3 } },
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, routes: Record<string, Handler> = {}) {
  const issued = { id: 'd1', docType: 'TAX_INVOICE_RECEIPT', number: 70045, displayNumber: '70045', documentDate: '2026-12-19', allocationSource: null, vatTreatment: 'STANDARD', fx: null };
  const api = stubApi({
    'GET /v1/me': () => ok(ME),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    [`GET /v1/customers/${C1}`]: () => ok({ ...CUSTOMERS[0], kind: 'PERSON', taxId: null, country: null }),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 2 }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null, allocationSkipped: null }),
    [`GET /v1/payments/${E1}`]: () => ok({ id: E1, version: 3, customerId: null }),
    [`PUT /v1/payments/${E1}/client`]: (r) => ok({ id: E1, version: 4, ...(r.body as object) }),
    'POST /v1/issued-documents': () => ok(issued, 201),
    ...routes,
  });
  return { ...renderPortal(path), api, user: userEvent.setup() };
}

const TO_ISSUE = `/p/${ORG_A}/documents/to-issue`;

async function openNoClientRow(user: ReturnType<typeof userEvent.setup>) {
  const group = await screen.findByTestId('due-group-none');
  expect(within(group).getByRole('heading', { level: 3 })).toHaveTextContent('No client');
  expect(within(group).queryByTestId('due-issue-all-none')).toBeNull();
  await user.click(within(group).getByTestId(`due-choose-client-${E1}`));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
}

describe('To issue: a Received with no client (MUT-1956, S3a)', () => {
  it('sits under No client with no Issue all; its row reads Choose a client, never a reason line', async () => {
    portal(TO_ISSUE);
    const group = await screen.findByTestId('due-group-none');
    expect(within(group).getByTestId(`due-choose-client-${E1}`)).toHaveTextContent('Choose a client');
    expect(within(group).queryByTestId('due-issue-all-none')).toBeNull();
    expect(screen.getByTestId(`due-issue-all-${C1}`)).toBeInTheDocument();
  });
});

describe('the issue drawer asks for the customer first (MUT-1956, option A)', () => {
  it('from a no-client Received: the step shows with Skip; choosing a client waits for Add the client to the income, then issues to them', async () => {
    const { user, api } = portal(TO_ISSUE);
    const drawer = await openNoClientRow(user);
    expect(drawer.getByTestId('issue-skip-customer')).toHaveTextContent('Skip (private sale)');
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('customer_step_shown', { place: 'to_issue', entry: 'received', can_skip: true, doc_type: 'tax_invoice_receipt' }));

    await user.type(drawer.getByLabelText('Client'), 'Al-Quds');
    await user.click(await drawer.findByRole('option', { name: /Al-Quds Bakery/ }));
    expect(await drawer.findByText('The income is recorded with no client')).toBeInTheDocument();
    expect(drawer.queryByTestId('issue-skip-customer')).toBeNull();
    const submit = screen.getByTestId('issue-submit');
    expect(submit).toBeDisabled();
    expect(api.count(`PUT /v1/payments/${E1}/client`)).toBe(0);

    await user.click(drawer.getByTestId('issue-add-to-income'));
    await waitFor(() => expect(api.count(`PUT /v1/payments/${E1}/client`)).toBe(1));
    const put = api.calls.find((c) => c.method === 'PUT' && c.url.pathname === `/v1/payments/${E1}/client`)!;
    expect(put.body).toEqual({ customerId: C1 });
    expect(put.headers.get('if-match')).toBe('3');
    await waitFor(() => expect(drawer.queryByTestId('issue-add-income')).toBeNull());
    expect(drawer.getByLabelText('Client')).toBeDisabled();

    await waitFor(() => expect(screen.getByTestId('issue-submit')).toBeEnabled());
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(1));
    const body = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ customerId: C1, fromEntry: { kind: 'received', id: E1 } });
    expect(body).not.toHaveProperty('skipCustomer');
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('customer_step_done', { how: 'chosen', updated_income: true, over_threshold: false, doc_type: 'tax_invoice_receipt' }));
    expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ buyer_step: 'chosen' }));
  });

  it('opens on the client field with its suggestions closed, so Skip can be pressed at once (MUT-2594)', async () => {
    // The drawer focuses the field by itself only while issue first is on (MUT-2141).
    const issueFirst = { ...ME, user: { ...ME.user, features: [...ME.user.features, 'issue_first'] } };
    const { user } = portal(TO_ISSUE, { 'GET /v1/me': () => ok(issueFirst) });
    const drawer = await openNoClientRow(user);
    const field = drawer.getByLabelText('Client');
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(drawer.queryByRole('listbox')).toBeNull();
    await user.click(drawer.getByTestId('issue-skip-customer'));
    expect(drawer.getByTestId('issue-private-sale')).toHaveTextContent('Private sale');
  });

  it('Skip folds the field to Private sale and the issue says skipCustomer, with no client', async () => {
    const { user, api } = portal(TO_ISSUE);
    const drawer = await openNoClientRow(user);
    await user.click(drawer.getByTestId('issue-skip-customer'));
    expect(drawer.getByTestId('issue-private-sale')).toHaveTextContent('Private sale');
    await waitFor(() => expect(screen.getByTestId('issue-submit')).toBeEnabled());
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(1));
    const body = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ skipCustomer: true, fromEntry: { kind: 'received', id: E1 } });
    expect(body).not.toHaveProperty('customerId');
    expect(api.count(`PUT /v1/payments/${E1}/client`)).toBe(0);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('customer_step_done', expect.objectContaining({ how: 'skipped', updated_income: false })));
    expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ buyer_step: 'skipped' }));
  });

  it('pressing Private sale opens the search again; nothing issues with neither a client nor Skip', async () => {
    const { user, api } = portal(TO_ISSUE);
    const drawer = await openNoClientRow(user);
    await user.click(drawer.getByTestId('issue-skip-customer'));
    await user.click(drawer.getByTestId('issue-private-sale'));
    expect(drawer.getByLabelText('Client')).toBeInTheDocument();
    await user.click(screen.getByTestId('issue-submit'));
    expect(await drawer.findByText('Choose the client.')).toBeInTheDocument();
    expect(api.count('POST /v1/issued-documents')).toBe(0);
  });

  it('a failed link says so and keeps Issue waiting', async () => {
    const { user, api } = portal(TO_ISSUE, { [`PUT /v1/payments/${E1}/client`]: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }) });
    const drawer = await openNoClientRow(user);
    await user.type(drawer.getByLabelText('Client'), 'Al-Quds');
    await user.click(await drawer.findByRole('option', { name: /Al-Quds Bakery/ }));
    await user.click(await drawer.findByTestId('issue-add-to-income'));
    expect(await drawer.findByText('Not saved. Try again.')).toBeInTheDocument();
    expect(screen.getByTestId('issue-submit')).toBeDisabled();
    expect(api.count('POST /v1/issued-documents')).toBe(0);
  });

  it('closing with the step unanswered counts customer_step_closed', async () => {
    const { user } = portal(TO_ISSUE);
    const drawer = await openNoClientRow(user);
    await user.type(drawer.getByLabelText('Client'), 'Zz');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('customer_step_closed', { place: 'to_issue', had_input: true }));
  });
});

describe('a New document asks for the customer too (MUT-1956, Q2)', () => {
  const openNew = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByTestId('issue-open'));
    return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
  };

  it('a receipt offers Skip; a tax invoice has none and needs a client; switching back to a receipt offers it again', async () => {
    const { user, api } = portal(`/p/${ORG_A}/owed`);
    const drawer = await openNew(user);
    await user.click(drawer.getByRole('radio', { name: /^Receipt/ }));
    expect(drawer.getByTestId('issue-skip-customer')).toBeInTheDocument();
    await user.click(drawer.getByTestId('issue-skip-customer'));
    expect(drawer.getByTestId('issue-private-sale')).toBeInTheDocument();
    await user.click(drawer.getByRole('radio', { name: /^Tax invoice$/ }));
    expect(drawer.queryByTestId('issue-private-sale')).toBeNull();
    expect(drawer.queryByTestId('issue-skip-customer')).toBeNull();
    await user.click(screen.getByTestId('issue-submit'));
    expect(await drawer.findByText('Choose the client.')).toBeInTheDocument();
    expect(api.count('POST /v1/issued-documents')).toBe(0);
    await user.click(drawer.getByRole('radio', { name: /^Receipt/ }));
    expect(drawer.getByTestId('issue-skip-customer')).toBeInTheDocument();
  });

  it('a standalone invoice-receipt (not from a Received) has no Skip', async () => {
    const { user } = portal(`/p/${ORG_A}/owed`);
    const drawer = await openNew(user);
    await user.click(drawer.getByRole('radio', { name: /^Tax invoice\/receipt/ }));
    expect(drawer.queryByTestId('issue-skip-customer')).toBeNull();
  });
});

describe('a stored private sale (MUT-1956, S3b)', () => {
  it('waits in its own Private sale group, before No client, and Issue all issues it as private sales', async () => {
    const { user, api } = portal(TO_ISSUE, {
      'POST /v1/documents-due/issue': (r) => {
        const body = r.body as { items: Array<{ kind: string; id: string }> };
        return ok({ results: body.items.map((entry) => ({ entry, status: 'issued', reason: null, document: null })), issued: body.items.length });
      },
    });
    const groups = await screen.findAllByTestId(/^due-group-/);
    expect(groups.map((g) => within(g).getByRole('heading', { level: 3 }).textContent)).toEqual(['Al-Quds Bakery', 'Private sale', 'No client']);
    const group = screen.getByTestId('due-group-private');
    await user.click(within(group).getByTestId('due-issue-all-private'));
    await user.click(screen.getByRole('button', { name: 'Issue 1' }));
    await waitFor(() => expect(api.count('POST /v1/documents-due/issue')).toBe(1));
    const body = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/documents-due/issue')!.body;
    expect(body).toEqual({ customerId: null, privateSale: true, items: [{ kind: 'received', id: E3 }] });
  });

  it('its Issue opens the drawer with Skip already pressed, and the issue says skipCustomer', async () => {
    const { user, api } = portal(TO_ISSUE);
    const group = await screen.findByTestId('due-group-private');
    await user.click(within(group).getByTestId(`due-issue-${E3}`));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    expect(drawer.getByTestId('issue-private-sale')).toHaveTextContent('Private sale');
    await waitFor(() => expect(screen.getByTestId('issue-submit')).toBeEnabled());
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ skipCustomer: true, fromEntry: { kind: 'received', id: E3 } });
    expect(sent).not.toHaveProperty('customerId');
  });
});
