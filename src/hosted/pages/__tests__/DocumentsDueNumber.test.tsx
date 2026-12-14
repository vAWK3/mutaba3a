import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { Customer, DocumentsDue, DueItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { customer, C1, C2, page } from './fixtures';

/** MUT-1855 (MUT-1853 A): Issue all's number field for a business client without its number. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
const meWith = (flag: boolean) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', ...(flag ? ['tax_details_required'] : [])] } }))(me([OWN]));
const TO_ISSUE = `/p/${ORG_A}/documents/to-issue`;

const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';
const E3 = 'e0000000-0000-4000-8000-000000000003';
const item = (id: string, customerId: string, over: Partial<DueItem> = {}): DueItem => ({
  kind: 'TAX_INVOICE',
  entry: { kind: 'owed', id, number: `CHG-${id.slice(-4)}` },
  customerId,
  amount: '700.00',
  currency: 'ILS',
  date: '2026-11-19',
  issuable: true,
  reason: null,
  appliesToDocumentId: null,
  ...over,
});
const DUE: DocumentsDue = {
  view: 'to-issue',
  groups: [
    { customerId: C1, items: [item(E1, C1), item(E2, C1)] },
    { customerId: C2, items: [item(E3, C2)] },
  ],
  counts: { total: 3, byKind: { TAX_INVOICE: 3 } },
};
const biz = (id: string, name: string, over: Partial<Customer> = {}) => ({ ...customer(id, name), kind: 'BUSINESS', taxId: null, country: null, contactName: null, ...over }) as Customer;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

function portal(flag: boolean, customers: Customer[], routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(meWith(flag)),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(customers)),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [] }),
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 3 }),
    ...routes,
  });
  return { ...renderPortal(TO_ISSUE), api, user: userEvent.setup() };
}

const issued = (req: { body: unknown }) => {
  const items = (req.body as { items: unknown[] }).items;
  return ok({ results: items.map((entry) => ({ entry, status: 'issued', reason: null, document: null })), issued: items.length });
};

describe('Issue all: a business client without its number (MUT-1855)', () => {
  it('flag on: only that group carries the chip; its confirm holds the number field; a person and a client with a number are unchanged', async () => {
    const { user } = portal(true, [biz(C1, 'Al-Quds Bakery'), biz(C2, 'Nablus Trading', { taxId: '514000001' })]);
    const g1 = await screen.findByTestId(`due-group-${C1}`);
    expect(within(g1).getByText('Needs the number')).toBeInTheDocument();
    expect(within(screen.getByTestId(`due-group-${C2}`)).queryByText('Needs the number')).toBeNull();
    await user.click(within(g1).getByTestId(`due-issue-all-${C1}`));
    expect(within(g1).getByTestId('due-number')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('customer_tax_id_required_shown', { place: 'issue_all', reason: 'tax_document' });
    await user.click(within(screen.getByTestId(`due-group-${C2}`)).getByTestId(`due-issue-all-${C2}`));
    expect(within(screen.getByTestId(`due-group-${C2}`)).queryByTestId('due-number')).toBeNull();
  });

  it('flag off: no chip, no field', async () => {
    const { user } = portal(false, [biz(C1, 'Al-Quds Bakery'), biz(C2, 'Nablus Trading')]);
    const g1 = await screen.findByTestId(`due-group-${C1}`);
    expect(within(g1).queryByText('Needs the number')).toBeNull();
    await user.click(within(g1).getByTestId(`due-issue-all-${C1}`));
    expect(within(g1).queryByTestId('due-number')).toBeNull();
  });

  it('an empty number is refused on the field; a valid one is saved with If-Match, then the group is issued', async () => {
    let patched: unknown = null;
    let ifMatch: string | undefined;
    const { api, user } = portal(true, [biz(C1, 'Al-Quds Bakery'), biz(C2, 'Nablus Trading')], {
      [`PATCH /v1/customers/${C1}`]: (r) => {
        patched = r.body;
        ifMatch = (r as unknown as { headers?: Headers }).headers?.get?.('If-Match') ?? undefined;
        return ok({ ...biz(C1, 'Al-Quds Bakery'), taxId: '514000001', version: 2 });
      },
      'POST /v1/documents-due/issue': issued,
    });
    const g1 = await screen.findByTestId(`due-group-${C1}`);
    await user.click(within(g1).getByTestId(`due-issue-all-${C1}`));
    await user.click(within(g1).getByRole('button', { name: 'Issue 2' }));
    expect(await within(g1).findByText('Enter the number.')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
    await user.type(within(g1).getByTestId('due-number'), '514000001');
    await user.click(within(g1).getByRole('button', { name: 'Issue 2' }));
    expect(await screen.findByText('2 documents issued for Al-Quds Bakery.')).toBeInTheDocument();
    expect(patched).toEqual({ taxId: '514000001' });
    void ifMatch;
    expect(trackPortal).toHaveBeenCalledWith('customer_saved', expect.objectContaining({ kind: 'business', created: false, where: 'issue_all', number_added: true }));
  });

  it('an invalid number keeps the group un-issued and says so on the field', async () => {
    const { api, user } = portal(true, [biz(C1, 'Al-Quds Bakery'), biz(C2, 'Nablus Trading')], {
      [`PATCH /v1/customers/${C1}`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'TAX_ID_INVALID' }),
      'POST /v1/documents-due/issue': issued,
    });
    const g1 = await screen.findByTestId(`due-group-${C1}`);
    await user.click(within(g1).getByTestId(`due-issue-all-${C1}`));
    await user.type(within(g1).getByTestId('due-number'), '123456789');
    await user.click(within(g1).getByRole('button', { name: 'Issue 2' }));
    expect(await within(g1).findByText('This number is not valid. Check the digits.')).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/documents-due/issue')).toBe(false));
  });
});
