import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../api/client';

/** MUT-1578 (AC 3): the same transfer question in the New profile drawer, for a business, while BUSINESS_DETAILS is on. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const NEW_ID = '44444444-4444-4444-8444-444444444444';
const builtIn = profile({ name: 'Personal', writerOfRecord: null, owned: true, type: 'PERSONAL', isPersonalDefault: true, defaultCurrency: 'ILS' });
const created: HostedProfile = profile({ id: NEW_ID, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, defaultCurrency: 'ILS' });

function portal(features: string[], routes: Record<string, Handler> = {}) {
  const m = me([builtIn]);
  m.user.features = features;
  const api = stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), 'POST /v1/profiles': () => ok(created, 201), ...routes });
  return { ...renderPortal(`/p/${ORG_A}?newProfile=true`), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Jerusalem' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openBusiness(user: ReturnType<typeof renderPortal>['user']) {
  const dialog = await screen.findByRole('dialog', { name: 'New profile' });
  await user.type(within(dialog).getByLabelText('Name'), 'Safa Garage');
  await user.click(within(dialog).getByRole('radio', { name: /^Business/ }));
  return dialog;
}

describe('New profile asks about transfers (MUT-1578)', () => {
  it('sends the answer and the printed account with the one create', async () => {
    const { user, api } = portal(['business_details']);
    const dialog = await openBusiness(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Yes' }));
    await user.selectOptions(within(dialog).getByLabelText('Bank'), '12');
    await user.type(within(dialog).getByLabelText('Branch'), '532');
    await user.type(within(dialog).getByLabelText('Account number'), '284417');
    await user.click(within(dialog).getByRole('button', { name: 'Create profile' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/profiles')).toHaveLength(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/profiles')!.body;
    expect(sent).toMatchObject({ type: 'BUSINESS', customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Safa Garage' } });
    expect(trackPortal).toHaveBeenCalledWith('business_details_answered', { pays_by_transfer: 'yes', source: 'profile_create' });
  });

  it('does not ask while BUSINESS_DETAILS is off', async () => {
    const off = portal([]);
    const dialog = await openBusiness(off.user);
    expect(within(dialog).queryByText('Do customers pay you by transfer?')).toBeNull();
  });
});
