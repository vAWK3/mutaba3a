import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { findProfilePage, ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, TaxIdentity } from '../../api/client';

/** MUT-1409 (epic MUT-1400): the business type at setup, Later, and Business details. CLIENT_IDENTITY is on for these. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const NEW_ID = '44444444-4444-4444-8444-444444444444';
const SHOP = 'd1111111-1111-4111-8111-111111111111';
const builtIn = profile({ name: 'Personal', writerOfRecord: null, owned: true, type: 'PERSONAL', isPersonalDefault: true, defaultCurrency: 'ILS' });
const created = (name: string): HostedProfile => profile({ id: NEW_ID, name, writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, defaultCurrency: 'ILS' });
const shop = { ...profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 }), taxIdentityState: 'ANSWERED' } as HostedProfile;

const identity = (over: Partial<TaxIdentity> = {}): TaxIdentity => ({
  legalName: 'Safa Garage Ltd',
  tradeName: null,
  businessType: 'LICENSED',
  incomeTaxTrack: 'REGULAR',
  activity: 'SERVICES',
  companyNumber: null,
  idNumber: { last4: '1234' },
  withholdingFileNumber: '912345678',
  vatFileNumber: null,
  answeredAt: '2026-12-01T10:00:00.000Z',
  laterAt: null,
  fieldChanges: {},
  changedByAccountant: [],
  version: 3,
  warnings: [],
  ...over,
});

function portal(path: string, routes: Record<string, Handler> = {}, profiles: HostedProfile[] = [builtIn]) {
  const m = me(profiles);
  m.user.features = ['client_identity'];
  const api = stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}
const calls = (list: StubRequest[], method: string, path: string) => list.filter((c) => c.method === method && c.url.pathname === path);

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Jerusalem' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openNew(user: ReturnType<typeof renderPortal>['user'], type: 'Personal' | 'Business') {
  const dialog = await screen.findByRole('dialog', { name: 'New profile' });
  await user.type(within(dialog).getByLabelText('Name'), 'Safa Garage');
  await user.click(within(dialog).getByRole('radio', { name: new RegExp(`^${type}`) }));
  return dialog;
}

describe('New profile asks the business type (AC 1)', () => {
  it('never asks a personal profile', async () => {
    const { user } = portal(`/p/${ORG_A}?newProfile=true`);
    const dialog = await openNew(user, 'Personal');
    expect(within(dialog).queryByText('Business type')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('Create waits for a type; a dealer also needs the income tax track, then sends both', async () => {
    const { user, api } = portal(`/p/${ORG_A}?newProfile=true`, { 'POST /v1/profiles': () => ok(created('Safa Garage'), 201) });
    const dialog = await openNew(user, 'Business');
    expect(within(dialog).getByText('Business type')).toBeInTheDocument();
    expect(within(dialog).queryByText('Income tax track')).toBeNull();
    const create = within(dialog).getByRole('button', { name: 'Create profile' });
    await user.click(create);
    expect(calls(api.calls, 'POST', '/v1/profiles')).toHaveLength(0);

    await user.click(within(dialog).getByRole('radio', { name: /Licensed dealer/ }));
    expect(await within(dialog).findByText('Income tax track')).toBeInTheDocument();
    await user.click(create);
    expect(calls(api.calls, 'POST', '/v1/profiles')).toHaveLength(0);

    await user.click(within(dialog).getByRole('radio', { name: /Small business/ }));
    await user.click(create);
    await waitFor(() => expect(calls(api.calls, 'POST', '/v1/profiles')).toHaveLength(1));
    expect(calls(api.calls, 'POST', '/v1/profiles')[0]!.body).toMatchObject({ taxIdentity: { businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS' } });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_identity_answered', { business_type: 'licensed', at: 'setup' }));
  });

  it('a company has no track step', async () => {
    const { user, api } = portal(`/p/${ORG_A}?newProfile=true`, { 'POST /v1/profiles': () => ok(created('Safa Garage'), 201) });
    const dialog = await openNew(user, 'Business');
    await user.click(within(dialog).getByRole('radio', { name: /^Company/ }));
    expect(within(dialog).queryByText('Income tax track')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Create profile' }));
    await waitFor(() => expect(calls(api.calls, 'POST', '/v1/profiles')).toHaveLength(1));
    expect(calls(api.calls, 'POST', '/v1/profiles')[0]!.body).toMatchObject({ taxIdentity: { businessType: 'COMPANY' } });
  });

  it('Later creates the profile with no answer, then says Later', async () => {
    const { user, api } = portal(`/p/${ORG_A}?newProfile=true`, {
      'POST /v1/profiles': () => ok(created('Safa Garage'), 201),
      [`POST /v1/profiles/${NEW_ID}/tax-identity/later`]: () => ok(identity({ businessType: null, incomeTaxTrack: null, laterAt: '2026-12-08T10:00:00.000Z' })),
    });
    const dialog = await openNew(user, 'Business');
    await user.click(within(dialog).getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(calls(api.calls, 'POST', `/v1/profiles/${NEW_ID}/tax-identity/later`)).toHaveLength(1));
    expect(calls(api.calls, 'POST', '/v1/profiles')[0]!.body).not.toHaveProperty('taxIdentity');
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_identity_later', { at: 'setup' }));
  });

  it('asks nothing new where the server has the flag off', async () => {
    const m = me([builtIn]);
    stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes() });
    const { user } = renderPortal(`/p/${ORG_A}?newProfile=true`);
    const dialog = await openNew(user, 'Business');
    expect(within(dialog).queryByText('Business type')).toBeNull();
  });
});

describe('Business details (AC 2)', () => {
  const open = (routes: Record<string, Handler> = {}) =>
    portal(`/p/${SHOP}/profiles/${SHOP}/business`, { [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ changedByAccountant: ['withholdingFileNumber'] })), [`POST /v1/profiles/${SHOP}/tax-identity/seen`]: () => new Response(null, { status: 204 }), ...routes }, [shop]);

  it('MUT-1948: reads first, as facts in groups: the ID masked, the accountant’s change on its field; opening tells the server it was seen', async () => {
    const { api } = open();
    const dialog = await findProfilePage();
    expect(await within(dialog).findByText('Safa Garage Ltd')).toBeInTheDocument();
    expect(within(dialog).getByText('•••••1234')).toBeInTheDocument();
    expect(within(dialog).getByText('912345678')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Changed by your accountant')).toHaveLength(1);
    expect(within(dialog).queryByLabelText('Legal name')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    await waitFor(() => expect(calls(api.calls, 'POST', `/v1/profiles/${SHOP}/tax-identity/seen`)).toHaveLength(1));
  });

  it('Show reveals the full ID number (the audited read) and Save sends only what changed', async () => {
    const { user, api } = open({
      [`GET /v1/profiles/${SHOP}/tax-identity/id-number`]: () => ok({ idNumber: '123456782' }),
      [`PUT /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ tradeName: 'Safa', version: 4 })),
    });
    const dialog = await findProfilePage();
    await within(dialog).findByText('Safa Garage Ltd');
    await user.click(within(dialog).getByRole('button', { name: 'Show' }));
    expect(await within(dialog).findByText('123456782')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Edit Name' }));
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    await user.type(within(dialog).getByLabelText('Trade name'), 'Safa');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(1));
    const put = calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)[0]!;
    expect(put.body).toEqual({ tradeName: 'Safa' });
    expect(put.headers.get('if-match')).toBe('3');
  });

  it('MUT-1416: Line of business shows Services, changing it sends only that and tells analytics; the accountant\'s change carries its mark', async () => {
    const { user, api } = open({
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ changedByAccountant: ['activity'], activity: 'SERVICES' })),
      [`PUT /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ activity: 'LIBERAL_PROFESSION', version: 4 })),
    });
    const dialog = await findProfilePage();
    await within(dialog).findByText('Safa Garage Ltd');
    expect(within(dialog).getByTestId('changed-activity')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Edit Business type' }));
    const select = within(dialog).getByLabelText('Line of business');
    expect(select).toHaveValue('SERVICES');
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    await user.selectOptions(select, 'LIBERAL_PROFESSION');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(1));
    expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)[0]!.body).toEqual({ activity: 'LIBERAL_PROFESSION' });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_identity_answered', { business_type: 'licensed', at: 'settings', field: 'activity' }));
  });

  it('refuses a wrong ID number inline, as the person types, and sends nothing', async () => {
    const { user, api } = open({ [`GET /v1/profiles/${SHOP}/tax-identity/id-number`]: () => ok({ idNumber: '123456782' }) });
    const dialog = await findProfilePage();
    await within(dialog).findByText('Safa Garage Ltd');
    await user.click(within(dialog).getByRole('button', { name: 'Show' }));
    await within(dialog).findByText('123456782');
    await user.click(within(dialog).getByRole('button', { name: 'Edit Numbers' }));
    const field = await within(dialog).findByDisplayValue('123456782');
    await user.clear(field);
    await user.type(field, '123456789');
    expect(await within(dialog).findByText('Not a valid ID number')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(0);
  });

  it('a conflict says so and Reload reads again', async () => {
    const { user, api } = open({
      [`PUT /v1/profiles/${SHOP}/tax-identity`]: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: 5 }),
    });
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Name' }));
    await user.type(await within(dialog).findByLabelText('Trade name'), 'Safa');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Changed elsewhere.')).toBeInTheDocument();
    const reads = calls(api.calls, 'GET', `/v1/profiles/${SHOP}/tax-identity`).length;
    await user.click(within(dialog).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(calls(api.calls, 'GET', `/v1/profiles/${SHOP}/tax-identity`).length).toBeGreaterThan(reads));
  });
});
