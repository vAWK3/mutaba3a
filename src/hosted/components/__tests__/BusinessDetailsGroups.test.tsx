import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, findProfilePage, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup, TaxIdentity } from '../../api/client';
import { TRACK_INFO_URL } from '../../data/taxAuthorityLinks';

/**
 * MUT-1948 (option B) and MUT-1964: Business details reads first and edits one group at a time; a group with a gap
 * opens by itself; one summary names what issuing lacks; the type is one menu row; the income-tax track's (i) opens the
 * Tax Authority's page; with ONE_BUSINESS_IDENTITY the profile's address is a group, saved by PATCH /v1/profiles.
 */

const SHOP = 'd1111111-1111-4111-8111-111111111111';
const BASE_SETUP: IssuingSetup = { steps: { details: 'todo', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: false, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };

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

const shopOf = (over: Partial<HostedProfile> = {}): HostedProfile => ({ ...profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 7, ...over }), taxIdentityState: 'ANSWERED' }) as HostedProfile;

function portal(features: string[], routes: Record<string, Handler> = {}, shop: HostedProfile = shopOf()) {
  const m = me([shop]);
  m.user.features = features;
  const api = stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity()), ...routes });
  return { ...renderPortal(`/p/${SHOP}/profiles/${SHOP}/business`), api };
}
const calls = (list: { method: string; url: URL }[], method: string, path: string) => list.filter((c) => c.method === method && c.url.pathname === path);
const CLIENT_IDENTITY = ['client_identity'];
const ONE_IDENTITY = ['client_identity', 'one_business_identity', 'invoicing'];

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('online'));
  vi.unstubAllGlobals();
});

describe('Business details, option B (MUT-1948)', () => {
  it('a complete profile reads as four groups of facts, none open, no footer', async () => {
    portal(CLIENT_IDENTITY);
    const dialog = await findProfilePage();
    await within(dialog).findByText('Safa Garage Ltd');
    for (const name of ['Name', 'Business type', 'Numbers']) expect(within(dialog).getByRole('button', { name: `Edit ${name}` })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Edit Address' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(within(dialog).queryByTestId('identity-summary')).toBeNull();
  });

  it('a group still empty opens by itself, with no footer until something changes (MUT-2669), and the others stay read-only', async () => {
    portal(CLIENT_IDENTITY, { [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: null })) });
    const dialog = await findProfilePage();
    expect(await within(dialog).findByLabelText('Legal name')).toHaveValue('');
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Edit Numbers' })).toBeInTheDocument();
  });

  it('the setup’s gaps open their groups and make one summary; filling one takes it out of the summary', async () => {
    const { user } = portal(CLIENT_IDENTITY.concat('invoicing'), {
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: null, businessType: null, incomeTaxTrack: null })),
      'GET /v1/issuing/setup': () => ok({ ...BASE_SETUP, missing: ['TAX_IDENTITY'], taxIdentityFields: ['businessType', 'legalName'] }),
    });
    const dialog = await findProfilePage();
    const summary = await within(dialog).findByTestId('identity-summary');
    expect(summary).toHaveTextContent('To issue documents, add: Legal name · Business type');
    await user.type(within(dialog).getByLabelText('Legal name'), 'Safa');
    await waitFor(() => expect(within(dialog).getByTestId('identity-summary')).toHaveTextContent('To issue documents, add: Business type'));
    expect(within(dialog).queryByText('Needed to issue')).toBeNull();
  });

  it('the type is one menu row; the track appears for a dealer only, each choice with an (i) to the Tax Authority and no explainer line', async () => {
    const { user } = portal(CLIENT_IDENTITY);
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Business type' }));
    const type = within(dialog).getByRole('combobox', { name: 'Business type' });
    expect(type).toHaveValue('LICENSED');
    expect(within(dialog).queryByText(/full annual report/)).toBeNull();
    const regular = within(dialog).getByRole('link', { name: /Regular/ });
    const small = within(dialog).getByRole('link', { name: /Small business/ });
    expect(regular).toHaveAttribute('href', TRACK_INFO_URL.REGULAR);
    expect(small).toHaveAttribute('href', TRACK_INFO_URL.SMALL_BUSINESS);
    for (const link of [regular, small]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    }
    await user.selectOptions(type, 'COMPANY');
    expect(within(dialog).queryByRole('link', { name: /Regular/ })).toBeNull();
  });

  it('switching to Company keeps the ID typed under Licensed, sends only what Company takes, and switching back finds it', async () => {
    const { user, api } = portal(CLIENT_IDENTITY, {
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ idNumber: null, businessType: 'LICENSED' })),
      [`PUT /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ businessType: 'COMPANY', version: 4 })),
    });
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Numbers' }));
    await user.type(within(dialog).getByLabelText('ID number (ת.ז.)'), '123456782');
    await user.click(within(dialog).getByRole('button', { name: 'Edit Business type' }));
    const type = within(dialog).getByRole('combobox', { name: 'Business type' });
    await user.selectOptions(type, 'COMPANY');
    expect(within(dialog).queryByLabelText('ID number (ת.ז.)')).toBeNull();
    expect(within(dialog).getByLabelText('Company number (ח.פ.)')).toBeInTheDocument();
    await user.selectOptions(type, 'LICENSED');
    expect(within(dialog).getByLabelText('ID number (ת.ז.)')).toHaveValue('123456782');
    await user.selectOptions(type, 'COMPANY');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(1));
    expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)[0] as unknown as { body: unknown }).toMatchObject({ body: { businessType: 'COMPANY' } });
    expect((calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)[0] as unknown as { body: Record<string, unknown> }).body).not.toHaveProperty('idNumber');
  });

  it('Cancel discards what was typed and draws the groups again from what is saved', async () => {
    const { user } = portal(CLIENT_IDENTITY);
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Name' }));
    await user.type(within(dialog).getByLabelText('Trade name'), 'Safa');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await within(dialog).findByRole('button', { name: 'Edit Name' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Trade name')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('offline: Save stays off and says so', async () => {
    const { user } = portal(CLIENT_IDENTITY);
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Name' }));
    await user.type(within(dialog).getByLabelText('Trade name'), 'Safa');
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(within(dialog).getAllByText('Offline').length).toBeGreaterThan(0);
  });
});

describe('the address in Business details (MUT-1964)', () => {
  it('flag off: no address group', async () => {
    portal(CLIENT_IDENTITY);
    const dialog = await findProfilePage();
    await within(dialog).findByText('Safa Garage Ltd');
    expect(within(dialog).queryByText('Address')).toBeNull();
  });

  it('flag on, no address yet: its group opens by itself; saving sends PATCH /v1/profiles with the read version and the profile’s country, then no identity write', async () => {
    const { user, api } = portal(ONE_IDENTITY, {
      [`PATCH /v1/profiles/${SHOP}`]: () => ok({ profile: shopOf({ version: 8, address: { line1: 'Main St 1', city: 'Nazareth', postalCode: null, country: 'IL' } }), typeChange: null }),
      'GET /v1/issuing/setup': () => ok({ ...BASE_SETUP }),
    });
    const dialog = await findProfilePage();
    const street = await within(dialog).findByLabelText('Street and number');
    await user.type(street, 'Main St 1');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Required')).toBeInTheDocument();
    expect(calls(api.calls, 'PATCH', `/v1/profiles/${SHOP}`)).toHaveLength(0);
    await user.type(within(dialog).getByLabelText('City'), 'Nazareth');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(api.calls, 'PATCH', `/v1/profiles/${SHOP}`)).toHaveLength(1));
    const patch = api.calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({ address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } });
    expect(patch.headers.get('If-Match')).toBe('7');
    expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(0);
  });

  it('D5: an empty legal name shows the profile’s name, unsaved until Save', async () => {
    const { user, api } = portal(ONE_IDENTITY, {
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: null })),
      [`PUT /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: 'Safa Garage', version: 4 })),
      'GET /v1/issuing/setup': () => ok({ ...BASE_SETUP }),
    });
    const dialog = await findProfilePage();
    expect(await within(dialog).findByLabelText('Legal name')).toHaveValue('Safa Garage');
    expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(0);
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(api.calls, 'PUT', `/v1/profiles/${SHOP}/tax-identity`)).toHaveLength(1));
  });

  it('a refusal for the second sign-in step shows its prompt and keeps what was typed', async () => {
    const { user } = portal(ONE_IDENTITY, {
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity()),
      [`PATCH /v1/profiles/${SHOP}`]: () => fail(403, 'TWO_FACTOR_SETUP_REQUIRED', { enrolled: false }),
      'GET /v1/issuing/setup': () => ok({ ...BASE_SETUP }),
    }, shopOf({ address: { line1: 'Old St 2', city: 'Haifa', postalCode: null, country: 'IL' } }));
    const dialog = await findProfilePage();
    await user.click(await within(dialog).findByRole('button', { name: 'Edit Address' }));
    const street = within(dialog).getByLabelText('Street and number');
    await user.clear(street);
    await user.type(street, 'New St 3');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByTestId('two-factor-issuing-prompt')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Street and number')).toHaveValue('New St 3');
  });
});

describe('One save on the page (MUT-2669)', () => {
  const saves = (dialog: HTMLElement) => within(dialog).queryAllByRole('button', { name: 'Save' });
  const rename = async (user: ReturnType<typeof portal>['user'], dialog: HTMLElement) => {
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Safa Motors');
  };

  it('a gap opens its group, and renaming the business shows the name form’s Save alone', async () => {
    const { user } = portal(CLIENT_IDENTITY, { [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: null })) });
    const dialog = await findProfilePage();
    await within(dialog).findByLabelText('Legal name');
    expect(saves(dialog)).toHaveLength(0);
    await rename(user, dialog);
    expect(saves(dialog)).toHaveLength(1);
    expect(saves(dialog)[0]).toHaveAttribute('form', 'hosted-profile-edit-form');
  });

  it('a legal name only offered from the profile keeps its Save until the name is changed; typing below brings it back', async () => {
    const { user } = portal(ONE_IDENTITY, {
      [`GET /v1/profiles/${SHOP}/tax-identity`]: () => ok(identity({ legalName: null })),
      'GET /v1/issuing/setup': () => ok(BASE_SETUP),
    });
    const dialog = await findProfilePage();
    expect(await within(dialog).findByLabelText('Legal name')).toHaveValue('Safa Garage');
    expect(saves(dialog)).toHaveLength(1);
    expect(saves(dialog)[0]).toHaveAttribute('form', 'hosted-business-details-form');
    await rename(user, dialog);
    expect(saves(dialog)).toHaveLength(1);
    expect(saves(dialog)[0]).toHaveAttribute('form', 'hosted-profile-edit-form');
    await user.type(within(dialog).getByLabelText('Legal name'), ' Ltd');
    expect(saves(dialog).map((b) => b.getAttribute('form'))).toEqual(['hosted-profile-edit-form', 'hosted-business-details-form']);
  });
});
