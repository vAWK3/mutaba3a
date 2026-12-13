import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/** MUT-1856 (epic MUT-1401, ADR-541): a business profile fills its own tax details in the issue drawer before it issues. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const BLOCKED: IssuingSetup = { ...READY, canIssue: false, missing: ['TAX_IDENTITY'], taxIdentityFields: ['businessType', 'legalName'], ownerRemindedAt: null };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const IDENTITY = { legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, idNumber: null, withholdingFileNumber: null, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 3, warnings: [] };
const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };

function portal(options: { role?: 'BOOKKEEPER'; setup?: () => IssuingSetup; routes?: Record<string, Handler> }) {
  const shop: HostedProfile = {
    ...profile({ writerOfRecord: null, owned: options.role !== 'BOOKKEEPER', type: 'BUSINESS', issuesInvoicesElsewhere: false, ...(options.role ? { role: options.role } : {}) }),
    owners: [{ userId: '99999999-9999-4999-8999-999999999999', name: 'Nour', email: 'n@x.ps', creator: true }],
  } as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details', 'client_identity'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok((options.setup ?? (() => BLOCKED))()),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    [`GET /v1/profiles/${ORG_A}/tax-identity`]: () => ok(IDENTITY),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    ...options.routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}
type User = ReturnType<typeof renderPortal>['user'];
const open = async (user: User) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const fill = async (user: User, drawer: ReturnType<typeof within>) => {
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

describe('the owner fixes the tax details where they are (MUT-1856)', () => {
  it('shows only what is missing, saves it when Issue is pressed, then issues', async () => {
    let fixed = false;
    const { user, api } = portal({
      setup: () => (fixed ? READY : BLOCKED),
      routes: {
        [`PUT /v1/profiles/${ORG_A}/tax-identity`]: () => {
          fixed = true;
          return ok({ ...IDENTITY, businessType: 'COMPANY', legalName: 'Studio Ltd', companyNumber: '515234565', version: 4 });
        },
        'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), docType: 'TAX_INVOICE', allocationSource: 'NONE' }, 201),
      },
    });
    const drawer = await open(user);
    expect(await drawer.findByTestId('tax-details-card')).toBeInTheDocument();
    expect(drawer.getByTestId('missing-mark')).toBeInTheDocument();
    expect(drawer.queryByTestId('issue-blocked')).toBeNull();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_details_required_shown', { role: 'owner', missing_count: 2, malafat: false }));
    await fill(user, drawer);
    await user.click(await drawer.findByLabelText('Company'));
    await user.type(drawer.getByTestId('tax-details-legalName'), 'Studio Ltd');
    await user.type(await drawer.findByTestId('tax-details-companyNumber'), '515234565');
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(1));
    const put = api.calls.find((c) => c.method === 'PUT');
    expect(put?.body).toEqual({ businessType: 'COMPANY', legalName: 'Studio Ltd', companyNumber: '515234565' });
    expect(put?.headers.get('If-Match')).toBeTruthy();
    expect(trackPortal).toHaveBeenCalledWith('tax_identity_answered', { business_type: 'company', at: 'issue' });
  });

  it('Issue with the fields empty flags them and sends nothing', async () => {
    const { user, api } = portal({});
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect((await drawer.findAllByText('Needed to issue')).length).toBeGreaterThan(0);
    expect(api.count(`PUT /v1/profiles/${ORG_A}/tax-identity`)).toBe(0);
    expect(api.count('POST /v1/issued-documents')).toBe(0);
  });

  it('a wrong check digit is told on the field, and nothing is written', async () => {
    const { user, api } = portal({});
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(await drawer.findByLabelText('Company'));
    await user.type(drawer.getByTestId('tax-details-legalName'), 'Studio Ltd');
    await user.type(await drawer.findByTestId('tax-details-companyNumber'), '515234566');
    expect(await drawer.findByText('Not a valid number')).toBeInTheDocument();
    await user.click(drawer.getByTestId('issue-submit'));
    expect(api.count(`PUT /v1/profiles/${ORG_A}/tax-identity`)).toBe(0);
  });
});

describe('the bookkeeper sees what is missing and who fills it (MUT-1856)', () => {
  it('no edit controls, Issue is off, and Remind the owner sends one reminder', async () => {
    const { user, api } = portal({
      role: 'BOOKKEEPER',
      routes: { [`POST /v1/profiles/${ORG_A}/tax-identity/remind`]: () => ok({ remindedAt: new Date().toISOString(), sent: true }) },
    });
    const drawer = await open(user);
    const card = await drawer.findByTestId('tax-details-card');
    expect(within(card).getByTestId('tax-details-missing')).toHaveTextContent('Missing: Business type · Legal name');
    expect(card).toHaveTextContent('An owner fills these: Nour');
    expect(within(card).queryByRole('textbox')).toBeNull();
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_details_required_shown', { role: 'bookkeeper', missing_count: 2, malafat: false }));
    await user.click(within(card).getByTestId('tax-details-remind'));
    expect(await within(card).findByTestId('tax-details-reminded')).toHaveTextContent(/Reminder sent · \d\d:\d\d/);
    expect(api.count(`POST /v1/profiles/${ORG_A}/tax-identity/remind`)).toBe(1);
    expect(trackPortal).toHaveBeenCalledWith('tax_details_owner_reminded', { missing_count: 2 });
    expect(within(card).queryByTestId('tax-details-remind')).toBeNull();
  });

  it('a reminder already sent today shows its time and no button', async () => {
    const { user } = portal({ role: 'BOOKKEEPER', setup: () => ({ ...BLOCKED, ownerRemindedAt: new Date().toISOString() }) });
    const drawer = await open(user);
    const card = await drawer.findByTestId('tax-details-card');
    expect(within(card).getByTestId('tax-details-reminded')).toBeInTheDocument();
    expect(within(card).queryByTestId('tax-details-remind')).toBeNull();
  });
});

describe('everything else stays as it was (MUT-1856)', () => {
  it('a complete tax identity (or the flag off) shows no card', async () => {
    const { user } = portal({ setup: () => READY });
    const drawer = await open(user);
    expect(await drawer.findByTestId('issue-submit')).toBeEnabled();
    expect(drawer.queryByTestId('tax-details-card')).toBeNull();
  });

  it('with the address missing too, the setup list shows and links to Business details', async () => {
    const { user } = portal({ setup: () => ({ ...BLOCKED, missing: ['DETAILS', 'TAX_IDENTITY'], fields: ['address'] }) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('issue-blocked')).toBeInTheDocument();
    expect(drawer.getByTestId('open-business-details')).toBeInTheDocument();
    expect(drawer.queryByTestId('tax-details-card')).toBeNull();
  });
});
