import { describe, it, expect } from 'vitest';
import { within } from '@testing-library/react';
import { emptyProfileRoutes, findProfilePage, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import type { HostedProfile, IssuingSetup } from '../../../api/client';

/** MUT-1853 (epic MUT-1401): Business details carries the `missing` mark while the tax details needed to issue are missing. */

const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const BLOCKED: IssuingSetup = { ...READY, canIssue: false, missing: ['TAX_IDENTITY'], taxIdentityFields: ['businessType', 'legalName'], ownerRemindedAt: null };
const SHOP = 'd5555555-5555-4555-8555-555555555555';

function portal(setup: IssuingSetup) {
  const shop: HostedProfile = { ...profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 }), taxIdentityState: 'ANSWERED' } as HostedProfile;
  const account = me([shop]);
  account.user.features = [...account.user.features, 'invoicing', 'business_details', 'client_identity'];
  stubApi({ 'GET /v1/me': () => ok(account), ...emptyProfileRoutes(), 'GET /v1/issuing/setup': () => ok(setup) });
  return renderPortal(`/p/${SHOP}/profiles/${SHOP}`);
}

describe('Business details row (MUT-1853)', () => {
  it('shows the missing mark, named by the needed-to-issue words, while the tax details are missing', async () => {
    portal(BLOCKED);
    const page = await findProfilePage();
    const mark = await within(page).findByTestId('business-details-missing');
    expect(within(mark).getByRole('img', { name: 'Needed to issue' })).toBeInTheDocument();
  });

  it('shows no mark once the setup lists nothing missing', async () => {
    portal(READY);
    const page = await findProfilePage();
    expect(await within(page).findByRole('link', { name: /^Business details/ })).toBeInTheDocument();
    expect(within(page).queryByTestId('business-details-missing')).toBeNull();
  });
});
