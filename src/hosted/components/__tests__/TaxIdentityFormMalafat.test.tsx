import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/react';
import { emptyProfileRoutes, findProfilePage, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, TaxIdentity } from '../../api/client';

/** MUT-2913: a Malafat firm's printed fields are read-only for a partner who didn't create it, as the server says. */

const FIRM = 'd2222222-2222-4222-8222-222222222222';

const identity: TaxIdentity = {
  legalName: null,
  tradeName: null,
  businessType: 'LICENSED',
  incomeTaxTrack: 'REGULAR',
  activity: 'SERVICES',
  companyNumber: null,
  idNumber: null,
  withholdingFileNumber: null,
  vatFileNumber: null,
  answeredAt: '2026-12-01T10:00:00.000Z',
  laterAt: null,
  fieldChanges: {},
  changedByAccountant: [],
  version: 3,
  warnings: [],
  setInMalafat: ['legalName', 'businessType', 'companyNumber', 'idNumber', 'vatFileNumber'],
};

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Business details on a Malafat firm (MUT-2913)', () => {
  it('shows name, type and numbers read-only and leaves the other fields editable', async () => {
    const firm = { ...profile({ id: FIRM, name: 'Sader & Partners', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 }), taxIdentityState: 'ANSWERED' } as HostedProfile;
    const m = me([firm]);
    m.user.features = ['client_identity'];
    stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), [`GET /v1/profiles/${FIRM}/tax-identity`]: () => ok(identity) });
    renderPortal(`/p/${FIRM}/profiles/${FIRM}/business`);
    const page = await findProfilePage();
    expect(await within(page).findByLabelText('Legal name')).toHaveAttribute('readonly');
    fireEvent.click(within(page).getByRole('button', { name: 'Edit Business type' }));
    expect(within(page).getByRole('combobox', { name: 'Business type' })).toBeDisabled();
    expect(within(page).getByLabelText(/^ID number/)).toHaveAttribute('readonly');
    expect(within(page).queryByRole('button', { name: 'Add a VAT file number' })).not.toBeInTheDocument();
    expect(within(page).getByLabelText('Trade name')).not.toHaveAttribute('readonly');
    expect(within(page).getByLabelText('Withholding file number')).not.toHaveAttribute('readonly');
    expect(within(page).getByText(/Managed in Malafat/)).toBeInTheDocument();
  });
});
