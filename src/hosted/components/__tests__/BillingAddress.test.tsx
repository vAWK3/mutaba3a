import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { COUNTRY_LAYERS, IN_UK, UNCONFIRMED } from '../../__tests__/countryFixtures';
import type { BillingDetails, HostedProfile } from '../../api/client';

/** MUT-2420 (ADR-785, wireframes 1A, 4 and 5): the billing address, confirmed on an old business and asked of a new one. */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const EMPTY: BillingDetails = { legalName: null, line1: null, city: null, postalCode: null, country: null, taxNumber: null, confirmedAt: null, countryLocked: false, version: 0 };
const PATH = `/v1/profiles/${ORG_A}/billing-details`;

function portal(path: string, options: { jurisdiction?: HostedProfile['jurisdiction']; details?: Partial<BillingDetails>; routes?: Record<string, Handler> } = {}) {
  const m = me([profile({ owned: true, type: 'BUSINESS', writerOfRecord: null, jurisdiction: options.jurisdiction ?? UNCONFIRMED })]);
  m.user.features = ['core_invoicing', 'client_identity'];
  m.countryLayers = COUNTRY_LAYERS as typeof m.countryLayers;
  const api = stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), [`GET ${PATH}`]: () => ok({ ...EMPTY, ...options.details }), ...options.routes });
  return { ...renderPortal(path), api };
}

beforeEach(() => trackPortal.mockClear());
afterEach(() => vi.unstubAllGlobals());

describe('confirming (wireframe 4)', () => {
  it('Home asks until it is confirmed, and Confirm opens the form', async () => {
    const { user } = portal(`/p/${ORG_A}`);
    const notice = await screen.findByTestId('billing-address-notice');
    expect(notice).toHaveTextContent('Confirm billing details by');
    expect(trackPortal).toHaveBeenCalledWith('billing_details_prompt_shown', { state: 'open' });
    await user.click(within(notice).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('dialog', { name: 'Confirm billing details' })).toBeInTheDocument();
  });

  it('chooses no country for the person, marks what is missing, then saves', async () => {
    let sent: unknown;
    const { user } = portal(`/p/${ORG_A}?billingAddress=${ORG_A}`, { routes: { [`PUT ${PATH}`]: (r) => { sent = r.body; return ok({ ...EMPTY, ...(r.body as object), confirmedAt: '2026-12-29T10:00:00.000Z', version: 1 }); } } });
    const dialog = within(await screen.findByRole('dialog', { name: 'Confirm billing details' }));
    const country = await dialog.findByRole('combobox', { name: /Country/ });
    expect(country).toHaveValue('');
    await user.click(dialog.getByRole('button', { name: 'Confirm' }));
    expect(dialog.getByText('Choose the country.')).toBeInTheDocument();
    expect(sent).toBeUndefined();
    await user.selectOptions(country, 'GB');
    await user.type(dialog.getByLabelText(/Legal name/), 'Northwind Ltd');
    await user.type(dialog.getByLabelText(/^Address/), '1 High St');
    await user.type(dialog.getByLabelText(/City/), 'London');
    await user.click(dialog.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(sent).toEqual({ country: 'GB', legalName: 'Northwind Ltd', line1: '1 High St', city: 'London' }));
    expect(trackPortal).toHaveBeenCalledWith('billing_details_confirmed', { at: 'prompt', own_rules: false });
  });

  it('after the first document the country is shown and can’t be changed', async () => {
    portal(`/p/${ORG_A}?billingAddress=${ORG_A}`, { jurisdiction: IN_UK, details: { country: 'GB', legalName: 'Northwind Ltd', line1: '1 High St', city: 'London', confirmedAt: '2026-12-29T10:00:00.000Z', countryLocked: true, version: 2 } });
    const dialog = within(await screen.findByRole('dialog', { name: 'Billing address' }));
    expect(await dialog.findByRole('combobox', { name: /Country/ })).toBeDisabled();
  });

  it('a refused save says so and keeps what was typed', async () => {
    const { user } = portal(`/p/${ORG_A}?billingAddress=${ORG_A}`, {
      details: { country: 'GB', legalName: 'Northwind Ltd', line1: '1 High St', city: 'London' },
      routes: { [`PUT ${PATH}`]: () => fail(409, 'CONFLICT', { reason: 'COUNTRY_LOCKED' }) },
    });
    const dialog = within(await screen.findByRole('dialog', { name: 'Confirm billing details' }));
    await user.click(await dialog.findByRole('button', { name: 'Confirm' }));
    expect(await dialog.findByText("The country can't be changed after the first document.")).toBeInTheDocument();
    expect(dialog.getByLabelText(/City/)).toHaveValue('London');
    // MUT-2743: the way on is a business of its own for that country.
    await user.click(dialog.getByRole('button', { name: 'Add a business' }));
    expect(await screen.findByRole('radio', { name: /^Business/ })).toBeInTheDocument();
  });
});

describe('a new business (wireframe 1A)', () => {
  it('asks for the address first; a country without its own rules asks no business type and no transfer details', async () => {
    let sent: Record<string, unknown> | undefined;
    const { user } = portal(`/p/${ORG_A}?newProfile=true`, { jurisdiction: IN_UK, routes: { 'POST /v1/profiles': (r) => { sent = r.body as Record<string, unknown>; return fail(500, 'INTERNAL'); } } });
    await user.click(await screen.findByRole('radio', { name: /^Business/ }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add a business' }));
    expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.selectOptions(dialog.getByRole('combobox', { name: /Country/ }), 'GB');
    await user.type(dialog.getByLabelText(/Legal name/), 'Northwind Ltd');
    await user.type(dialog.getByLabelText(/^Address/), '1 High St');
    await user.type(dialog.getByLabelText(/City/), 'London');
    await user.click(dialog.getByRole('button', { name: 'Next' }));
    expect(await dialog.findByLabelText('Name')).toHaveValue('Northwind Ltd');
    expect(dialog.queryByRole('radio', { name: /Licensed dealer/ })).toBeNull();
    await user.selectOptions(dialog.getByRole('combobox', { name: 'Default currency' }), 'EUR');
    // MUT-2773: and the other currencies it works with.
    await user.click(within(dialog.getByRole('group', { name: 'Also use' })).getByRole('button', { name: 'JOD' }));
    await user.click(dialog.getByRole('button', { name: 'Add the business' }));
    await waitFor(() => expect(sent).toMatchObject({ name: 'Northwind Ltd', type: 'BUSINESS', defaultCurrency: 'EUR', currencies: ['EUR', 'JOD'], billingDetails: { country: 'GB', city: 'London' } }));
    expect(sent).not.toHaveProperty('taxIdentity');
  });

  it('Israel brings its currency and its business types', async () => {
    const { user } = portal(`/p/${ORG_A}?newProfile=true`, { jurisdiction: IN_UK });
    await user.click(await screen.findByRole('radio', { name: /^Business/ }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add a business' }));
    await user.selectOptions(dialog.getByRole('combobox', { name: /Country/ }), 'IL');
    expect(dialog.getByText('Tax invoices, allocation numbers')).toBeInTheDocument();
    await user.type(dialog.getByLabelText(/Legal name/), 'Studio');
    await user.type(dialog.getByLabelText(/^Address/), '1 Main St');
    await user.type(dialog.getByLabelText(/City/), 'Haifa');
    await user.click(dialog.getByRole('button', { name: 'Next' }));
    expect(await dialog.findByRole('combobox', { name: 'Currency' })).toHaveValue('ILS');
    expect(dialog.getAllByRole('radio').length).toBeGreaterThan(2);
  });
});
