import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-1967 (MUT-1951 option C, replaces MUT-1855's portal part): adding a client from the issue drawer opens the full Add
 * client form as the drawer's second view, and returns to the draft with the client picked. The preview's
 * allocationSkipped (MUT-1966) shows one line with Add number.
 */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const SAMI = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Sami Khoury', version: 2, kind: 'PERSON', taxId: null, country: null, contactName: null, email: null, phone: null, address: null };
const NEW_ID = 'c2222222-2222-4222-8222-222222222222';

function portal(options: { features?: string[]; routes?: Record<string, Handler>; preview?: () => Response } = {}) {
  const shop: HostedProfile = {
    ...profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }),
    owners: [{ userId: '99999999-9999-4999-8999-999999999999', name: 'Nour', email: 'n@x.ps', creator: true }],
  } as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', ...(options.features ?? [])];
  let customers: object[] = [SAMI];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: customers, nextCursor: null }),
    [`GET /v1/customers/${SAMI.id}`]: () => ok(SAMI),
    'POST /v1/customers': (r) => {
      const created = { id: NEW_ID, version: 1, country: null, contactName: null, email: null, phone: null, address: null, taxId: null, ...(r.body as object) };
      customers = [...customers, created];
      return ok(created, 201);
    },
    'POST /v1/issued-documents/preview': options.preview ?? (() => ok({ lines: [], totals: {}, allocation: null, allocationSkipped: null })),
    ...options.routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}
type User = ReturnType<typeof renderPortal>['user'];
const open = async (user: User) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const lines = async (user: User, drawer: ReturnType<typeof within>) => {
  await user.type(drawer.getByLabelText('Description'), 'Brand design');
  await user.type(drawer.getByLabelText('Price'), '10000');
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('adding a client while issuing opens the full form (MUT-1967)', () => {
  it('Add «name» opens the second view on Business for a tax invoice, creates nothing until saved, and returns with the client picked', async () => {
    const { user, api } = portal();
    const drawer = await open(user);
    await lines(user, drawer);
    await user.type(drawer.getByLabelText('Client'), 'Galilee Bakery');
    await user.click(await drawer.findByRole('option', { name: /Galilee Bakery/ }));
    expect(api.count('POST /v1/customers')).toBe(0);
    expect(await screen.findByRole('dialog', { name: 'New client' })).toBeInTheDocument();
    const view = within(await screen.findByTestId('issue-client-view'));
    expect(view.getByRole('radio', { name: 'Business' })).toBeChecked();
    expect(view.getByLabelText('Business name')).toHaveValue('Galilee Bakery');
    expect(view.getByLabelText('Email')).toBeInTheDocument();
    expect(view.getByLabelText('Phone')).toBeInTheDocument();
    expect(view.getByLabelText('Address')).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('issue_client_form_opened', { opened_from: 'new', prefill: 'name' }));
    await user.type(view.getByLabelText('VAT file or company number'), '515234565');
    await user.type(view.getByLabelText('Email'), 'office@galilee.example');
    await user.click(screen.getByTestId('issue-client-save'));
    await waitFor(() => expect(api.count('POST /v1/customers')).toBe(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/customers')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ name: 'Galilee Bakery', kind: 'BUSINESS', taxId: '515234565', email: 'office@galilee.example' });
    // Back on the draft: the client picked, its number beside it, the lines as typed.
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
    expect(screen.queryByTestId('issue-client-view')).toBeNull();
    expect(await screen.findByTestId('issue-client-number')).toHaveTextContent('515234565');
    expect(screen.getByLabelText('Description')).toHaveValue('Brand design');
    expect(trackPortal).toHaveBeenCalledWith('customer_saved', expect.objectContaining({ kind: 'business', created: true, where: 'issue_panel', number_added: true, opened_from: 'new' }));
  });

  it('nine typed digits open the form on Business with the number', async () => {
    const { user } = portal();
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), '515234565');
    await user.click(await drawer.findByRole('option', { name: /515234565/ }));
    const view = within(await screen.findByTestId('issue-client-view'));
    expect(view.getByRole('radio', { name: 'Business' })).toBeChecked();
    expect(view.getByLabelText('VAT file or company number')).toHaveValue('515234565');
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('issue_client_form_opened', { opened_from: 'new', prefill: 'number' }));
  });

  it('a transaction invoice starts the new client on Person (today’s default)', async () => {
    const { user } = portal();
    const drawer = await open(user);
    await user.click(drawer.getByRole('radio', { name: /Transaction invoice/ }));
    await user.type(drawer.getByLabelText('Client'), 'Nour Haddad');
    await user.click(await drawer.findByRole('option', { name: /Nour Haddad/ }));
    const view = within(await screen.findByTestId('issue-client-view'));
    expect(view.getByRole('radio', { name: 'Person' })).toBeChecked();
  });

  it('back returns to the draft as it was, and nothing is created', async () => {
    const { user, api } = portal();
    const drawer = await open(user);
    await lines(user, drawer);
    await user.type(drawer.getByLabelText('Client'), 'Galilee Bakery');
    await user.click(await drawer.findByRole('option', { name: /Galilee Bakery/ }));
    await user.click(await screen.findByTestId('issue-client-back'));
    expect(screen.queryByTestId('issue-client-view')).toBeNull();
    expect(drawer.getByLabelText('Description')).toHaveValue('Brand design');
    expect(drawer.getByLabelText('Client')).toHaveValue('Galilee Bakery');
    expect(api.count('POST /v1/customers')).toBe(0);
    expect(trackPortal).toHaveBeenCalledWith('issue_client_form_closed', { opened_from: 'new', had_input: true });
  });

  it('with tax details required, a business without its number is stopped on the field', async () => {
    const { user, api } = portal({ features: ['tax_details_required'] });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), 'Galilee Bakery');
    await user.click(await drawer.findByRole('option', { name: /Galilee Bakery/ }));
    await screen.findByTestId('issue-client-view');
    await user.click(screen.getByTestId('issue-client-save'));
    expect(await screen.findByText('Enter the number.')).toBeInTheDocument();
    expect(api.count('POST /v1/customers')).toBe(0);
  });
});

describe('the no-allocation line (MUT-1966, MUT-1967)', () => {
  const skipped = () => ok({ lines: [], totals: {}, allocation: null, allocationSkipped: { reason: 'CUSTOMER_NO_NUMBER' } });

  it('shows one line under the client, Issue stays, and Add number updates that client', async () => {
    let patched: Record<string, unknown> | null = null;
    const { user } = portal({
      preview: skipped,
      routes: {
        [`PATCH /v1/customers/${SAMI.id}`]: (r) => {
          patched = r.body as Record<string, unknown>;
          return ok({ ...SAMI, ...(r.body as object), version: 3 });
        },
      },
    });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), 'Sami');
    await user.click(await drawer.findByRole('option', { name: /Sami Khoury/ }));
    await lines(user, drawer);
    const line = await screen.findByTestId('issue-allocation-skipped');
    expect(line).toHaveTextContent('No allocation number will be requested: the client has no number.');
    expect(screen.getByTestId('issue-submit')).not.toBeDisabled();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('allocation_skipped_shown', { doc_type: 'tax_invoice', reason: 'customer_no_number', kind: 'person', can_fix: true }));
    await user.click(within(line).getByTestId('issue-allocation-add-number'));
    expect(await screen.findByRole('dialog', { name: 'Sami Khoury' })).toBeInTheDocument();
    const number = screen.getByLabelText('ID or VAT file number');
    await waitFor(() => expect(number).toHaveFocus());
    await user.type(number, '516123452');
    await user.click(screen.getByTestId('issue-client-save'));
    await waitFor(() => expect(patched).toMatchObject({ taxId: '516123452' }));
    expect(trackPortal).toHaveBeenCalledWith('customer_saved', expect.objectContaining({ created: false, where: 'issue_panel', number_added: true, opened_from: 'allocation_line' }));
  });

  it('once Add number saves, the preview is asked again and the line goes', async () => {
    let numbered = false;
    const { user } = portal({
      preview: () => (numbered ? ok({ lines: [], totals: {}, allocation: null, allocationSkipped: null }) : skipped()),
      routes: {
        [`PATCH /v1/customers/${SAMI.id}`]: (r) => {
          numbered = true;
          return ok({ ...SAMI, ...(r.body as object), version: 3 });
        },
      },
    });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), 'Sami');
    await user.click(await drawer.findByRole('option', { name: /Sami Khoury/ }));
    await lines(user, drawer);
    await user.click(within(await screen.findByTestId('issue-allocation-skipped')).getByTestId('issue-allocation-add-number'));
    await user.type(await screen.findByLabelText('ID or VAT file number'), '516123452');
    await user.click(screen.getByTestId('issue-client-save'));
    await waitFor(() => expect(screen.queryByTestId('issue-allocation-skipped')).toBeNull());
  });

  it('a 409 CUSTOMER_TAX_ID_REQUIRED on Issue opens the client’s form on its number; the draft stays', async () => {
    const acme = { ...SAMI, id: 'c3333333-3333-4333-8333-333333333333', name: 'Acme Ltd', kind: 'BUSINESS' };
    const { user } = portal({
      routes: {
        'GET /v1/customers': () => ok({ items: [acme], nextCursor: null }),
        [`GET /v1/customers/${acme.id}`]: () => ok(acme),
        'POST /v1/issued-documents': () => fail(409, 'CONFLICT', { reason: 'CUSTOMER_TAX_ID_REQUIRED', customerId: acme.id }),
      },
    });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), 'Acme');
    await user.click(await drawer.findByRole('option', { name: /Acme Ltd/ }));
    await lines(user, drawer);
    await user.click(await drawer.findByTestId('issue-submit'));
    expect(await screen.findByRole('dialog', { name: 'Acme Ltd' })).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('customer_tax_id_required_shown', { place: 'issue_panel', reason: 'tax_document' }));
    await user.click(screen.getByTestId('issue-client-back'));
    expect(screen.getByLabelText('Description')).toHaveValue('Brand design');
  });
});
