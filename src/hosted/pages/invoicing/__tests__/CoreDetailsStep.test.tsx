import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { COUNTRY_LAYERS, IN_UK, coreRules } from '../../../__tests__/countryFixtures';

/** MUT-2420 (ADR-785, wireframe 2): the invoicing setup of a business outside every country layer. */
const SETUP = { steps: { details: 'todo', logo: 'todo', defaults: 'todo', numbering: 'todo', taxAuthority: 'todo' }, canIssue: false, missing: ['DETAILS', 'NUMBERING'], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'GB', countryLocked: false, liveJurisdictions: ['IL'] };

function portal() {
  const m = me([profile({ owned: true, type: 'BUSINESS', writerOfRecord: null, defaultCurrency: 'EUR', jurisdiction: IN_UK })]);
  m.user.features = ['invoicing', 'core_invoicing'];
  m.countryLayers = COUNTRY_LAYERS as typeof m.countryLayers;
  const saves: unknown[] = [];
  stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(null),
    'GET /v1/issuing/rules': () => ok(coreRules()),
    [`GET /v1/profiles/${ORG_A}/billing-details`]: () => ok({ legalName: 'Northwind Ltd', line1: '1 High St', city: 'London', postalCode: 'N1', country: 'GB', taxNumber: 'GB123', confirmedAt: '2026-12-29T10:00:00.000Z', countryLocked: false, version: 1 }),
    'PUT /v1/issuer': (r) => {
      saves.push(r.body);
      return ok({ ...(r.body as object), version: 1 });
    },
  });
  return { ...renderPortal(`/p/${ORG_A}/you/invoicing`), saves };
}

afterEach(() => vi.unstubAllGlobals());

describe('step 1', () => {
  it('starts from the billing address, asks no country or business type, and saves the business’s own tax', async () => {
    const { user, saves } = portal();
    expect(await screen.findByLabelText(/Legal name/)).toHaveValue('Northwind Ltd');
    expect(screen.getByLabelText(/Tax number/)).toHaveValue('GB123');
    expect(screen.queryByRole('combobox', { name: /Country/ })).toBeNull();
    expect(screen.getByText(/Step 1 of 4/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Email/), 'hi@northwind.co');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Choose one.')).toBeInTheDocument();
    expect(saves).toHaveLength(0);

    await user.click(screen.getByText('Add tax'));
    await user.type(screen.getByLabelText(/Tax name/), 'VAT');
    await user.type(screen.getByLabelText(/^Rate %/), '20');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(saves[0]).toMatchObject({ legalName: 'Northwind Ltd', vatId: 'GB123', tax: { name: 'VAT', rateBasisPoints: 2000 } }));
    expect(saves[0]).not.toHaveProperty('dealerType');
    expect(saves[0]).not.toHaveProperty('country');
  });
});
