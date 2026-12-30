import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { IN_ISRAEL, UNCONFIRMED, coreRules } from '../../__tests__/countryFixtures';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingRules, IssuingSetup } from '../../api/client';
import type { Jurisdiction } from '../../data/jurisdiction';

/**
 * MUT-2743: outside Israel a client's tax number is optional free text, as the server's core rules have it
 * (`rules.taxId.scheme` FREE_TEXT). In Israel, confirmed or not, the 9-digit rule and the required number stay.
 */
const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Harbour Books', version: 2, kind: 'BUSINESS', taxId: null, country: null, contactName: null, email: null, phone: null, address: null };

const core = coreRules();
const israelRules = {
  ...core,
  country: 'IL',
  rulesVersion: 'il-1',
  rules: {
    ...core.rules!,
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: null },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true, setByBusiness: false },
  },
} as unknown as IssuingRules;
const ABROAD = { jurisdiction: { country: 'EE', confirmed: true, confirmBy: null, capabilities: [] } as Jurisdiction, rules: core };
const ISRAEL = { jurisdiction: IN_ISRAEL, rules: israelRules };
const NOT_CONFIRMED = { jurisdiction: UNCONFIRMED, rules: israelRules };

const DUE = {
  view: 'to-issue',
  groups: [{ customerId: CLIENT.id, items: ['e1', 'e2'].map((e) => ({ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: `${e}000000-0000-4000-8000-000000000001`, number: `CHG-${e}` }, customerId: CLIENT.id, amount: '700.00', currency: 'EUR', date: '2026-11-19', issuable: true, reason: null, appliesToDocumentId: null })) }],
  counts: { total: 2, byKind: { TAX_INVOICE: 2 } },
};

function portal(where: { jurisdiction: Jurisdiction; rules: IssuingRules }, path = `/p/${ORG_A}/owed`) {
  const shop = { ...profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }), jurisdiction: where.jurisdiction } as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'tax_details_required'];
  const save: Handler = (r) => ok({ ...CLIENT, ...(r.body as object), id: 'c2222222-2222-4222-8222-222222222222' }, 201);
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ ...SETUP, country: where.rules.country }),
    'GET /v1/issuer': () => ok({ ...ISSUER, country: where.rules.country }),
    'GET /v1/issuing/rules': () => ok(where.rules),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    [`GET /v1/customers/${CLIENT.id}`]: () => ok(CLIENT),
    'POST /v1/customers': save,
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 2 }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null, allocationSkipped: null }),
  });
  return { ...renderPortal(path), api };
}
type User = ReturnType<typeof renderPortal>['user'];
const openIssue = async (user: User, api: ReturnType<typeof stubApi>) => {
  await user.click(await screen.findByTestId('issue-open'));
  await waitFor(() => expect(api.count('GET /v1/issuing/rules')).toBeGreaterThan(0));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const numberField = () => document.querySelector<HTMLInputElement>('input[id$="-client-form-tax-id"]')!;

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('a client’s tax number while issuing', () => {
  it('outside Israel: a business client without a number is picked and the drawer stays on the document', async () => {
    const { user, api } = portal(ABROAD);
    const drawer = await openIssue(user, api);
    await user.type(drawer.getByLabelText('Client'), 'Harbour');
    await user.click(await drawer.findByRole('option', { name: /Harbour Books/ }));
    await waitFor(() => expect(api.count(`GET /v1/customers/${CLIENT.id}`)).toBeGreaterThan(0));
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByTestId('issue-client-view')).toBeNull();
  });

  it('outside Israel: a new business client is saved without a number, or with any text as typed; no digits line, no registry', async () => {
    const { user, api } = portal(ABROAD);
    const drawer = await openIssue(user, api);
    await user.type(drawer.getByLabelText('Client'), 'Tartu Press');
    await user.click(await drawer.findByRole('option', { name: /Tartu Press/ }));
    await screen.findByTestId('issue-client-view');
    expect(numberField()).toHaveAttribute('inputmode', 'text');
    expect(numberField()).toHaveAttribute('maxlength', '32');
    expect(screen.queryByText('9 digits.')).toBeNull();
    await user.type(numberField(), '516-123-452');
    await user.click(screen.getByTestId('issue-client-save'));
    await waitFor(() => expect(api.count('POST /v1/customers')).toBe(1));
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/customers')!.body).toMatchObject({ name: 'Tartu Press', taxId: '516-123-452' });
    expect(api.calls.some((c) => c.url.pathname.includes('business-lookup'))).toBe(false);
  });

  it('outside Israel: a new business client needs no number', async () => {
    const { user, api } = portal(ABROAD);
    const drawer = await openIssue(user, api);
    await user.type(drawer.getByLabelText('Client'), 'Tartu Press');
    await user.click(await drawer.findByRole('option', { name: /Tartu Press/ }));
    await screen.findByTestId('issue-client-view');
    await user.click(screen.getByTestId('issue-client-save'));
    await waitFor(() => expect(api.count('POST /v1/customers')).toBe(1));
  });

  it.each([['in Israel', ISRAEL], ['in Israel, not confirmed yet', NOT_CONFIRMED]])('%s: the number is asked for, 9 digits, as before', async (_name, where) => {
    const { user, api } = portal(where);
    const drawer = await openIssue(user, api);
    await user.type(drawer.getByLabelText('Client'), 'Harbour');
    await user.click(await drawer.findByRole('option', { name: /Harbour Books/ }));
    await screen.findByTestId('issue-client-view');
    expect(numberField()).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText('9 digits.')).toBeInTheDocument();
    await user.click(screen.getByTestId('issue-client-save'));
    expect(await screen.findByText('Enter the number.')).toBeInTheDocument();
  });
});

describe('Issue all for a business client without a number', () => {
  const TO_ISSUE = `/p/${ORG_A}/documents/to-issue`;
  it('outside Israel: no number is asked', async () => {
    const { user, api } = portal(ABROAD, TO_ISSUE);
    const group = await screen.findByTestId(`due-group-${CLIENT.id}`);
    await waitFor(() => expect(api.count('GET /v1/issuing/rules')).toBeGreaterThan(0));
    await waitFor(() => expect(within(group).queryByText('Needs the number')).toBeNull());
    await user.click(within(group).getByTestId(`due-issue-all-${CLIENT.id}`));
    expect(within(group).queryByTestId('due-number')).toBeNull();
  });

  it.each([['in Israel', ISRAEL], ['in Israel, not confirmed yet', NOT_CONFIRMED]])('%s: the number is asked for, as before', async (_name, where) => {
    const { user } = portal(where, TO_ISSUE);
    const group = await screen.findByTestId(`due-group-${CLIENT.id}`);
    expect(await within(group).findByText('Needs the number')).toBeInTheDocument();
    await user.click(within(group).getByTestId(`due-issue-all-${CLIENT.id}`));
    expect(within(group).getByTestId('due-number')).toBeInTheDocument();
  });
});
