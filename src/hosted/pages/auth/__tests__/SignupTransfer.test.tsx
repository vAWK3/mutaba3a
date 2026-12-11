import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1578 (AC 2, 3): the transfer question after Your business, while BUSINESS_DETAILS is on. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));
vi.mock('../../../passkeys/webauthn', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../passkeys/webauthn')>()), passkeySupport: () => false }));

const TOKEN = 'k'.repeat(43);
const CREATE = 'POST /v1/profiles';
const personal = () => profile({ id: ORG_A, isPersonalDefault: true, type: 'PERSONAL' });
const business = () => profile({ id: ORG_B, name: 'Nour Trading', type: 'BUSINESS', defaultCurrency: 'ILS' });
const withDetails = () => {
  const m = me([personal()]);
  m.user.features = ['business_details'];
  return m;
};

function routes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  // As the server: signed out GET /v1/me is 401; once signed in, the account with its flags.
  let signedIn = false;
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => (signedIn ? ok(withDetails()) : fail(401, 'UNAUTHENTICATED')),
    'POST /v1/account-setup/check': () => ok({ state: 'valid', email: 'nour@firm.ps', locale: 'en', purpose: 'SIGNUP', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: '2026-10-19' }),
    'POST /v1/account-setup': () => ok({ email: 'nour@firm.ps' }),
    'POST /v1/sessions': () => {
      signedIn = true;
      return ok(withDetails());
    },
    [CREATE]: () => ok(business(), 201),
    ...extra,
  };
}

async function toTransferStep(extra: Record<string, Handler> = {}, elsewhere = false) {
  const api = stubApi(routes(extra));
  const view = renderPortal(`/setup#${TOKEN}`);
  const { user } = view;
  await user.click(await screen.findByRole('button', { name: 'For a business' }));
  await user.type(await screen.findByLabelText('New password'), 'a long enough passphrase');
  await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await user.type(await screen.findByLabelText('Business name'), 'Nour Trading');
  await user.type(screen.getByLabelText('Address'), '12 Omar Street');
  await user.type(screen.getByLabelText('City'), 'Ramallah');
  await user.selectOptions(screen.getByLabelText('Country'), 'PS');
  if (elsewhere) await user.click(screen.getByRole('switch', { name: 'I issue my invoices in another program' }));
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  return { ...view, api };
}
const creates = (api: { calls: Array<{ method: string; url: URL; body: unknown }> }) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CREATE);

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the transfer step (MUT-1578)', () => {
  it('Continue on Your business only moves to the question; nothing is created yet', async () => {
    const { api } = await toTransferStep();
    expect(await screen.findByText('Do customers pay you by transfer?')).toBeInTheDocument();
    expect(creates(api)).toHaveLength(0);
  });

  it('asks even when the sign-in answer lacks business_details and only GET /v1/me has it (release QA 2026-12-11)', async () => {
    // The sign-in routes build the account with fewer feature flags than GET /v1/me; the step reads the full one.
    let signedIn = false;
    const bare = me([personal()]);
    bare.user.features = [];
    await toTransferStep({
      'POST /v1/sessions': () => {
        signedIn = true;
        return ok(bare);
      },
      'GET /v1/me': () => (signedIn ? ok(withDetails()) : fail(401, 'UNAUTHENTICATED')),
    });
    expect(await screen.findByText('Do customers pay you by transfer?')).toBeInTheDocument();
  });

  it('Yes asks the account, validates, and the one create carries the answer and the printed account', async () => {
    const { user, api } = await toTransferStep();
    await user.click(await screen.findByRole('radio', { name: 'Yes' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Choose a bank')).toBeInTheDocument();
    expect(creates(api)).toHaveLength(0);
    await user.selectOptions(screen.getByLabelText('Bank'), '12');
    await user.type(screen.getByLabelText('Branch'), '532');
    await user.type(screen.getByLabelText('Account number'), '284417');
    expect(screen.getByLabelText('Account holder')).toHaveValue('Nour Trading');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(creates(api)).toHaveLength(1));
    expect(creates(api)[0]!.body).toMatchObject({ type: 'BUSINESS', customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Nour Trading' } });
    expect(trackPortal).toHaveBeenCalledWith('business_details_answered', { pays_by_transfer: 'yes', source: 'signup' });
    expect(JSON.stringify(trackPortal.mock.calls)).not.toContain('284417');
  });

  it('No continues at once with the answer false', async () => {
    const { user, api } = await toTransferStep();
    await user.click(await screen.findByRole('radio', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(creates(api)).toHaveLength(1));
    expect(creates(api)[0]!.body).toMatchObject({ customersPayByTransfer: false });
    expect(creates(api)[0]!.body).not.toHaveProperty('transferAccount');
  });

  it('Later creates the profile with nothing saved', async () => {
    const { user, api } = await toTransferStep();
    await user.click(await screen.findByRole('button', { name: 'Later' }));
    await waitFor(() => expect(creates(api)).toHaveLength(1));
    expect(creates(api)[0]!.body).not.toHaveProperty('customersPayByTransfer');
    expect(trackPortal).toHaveBeenCalledWith('business_details_answered', { pays_by_transfer: 'later', source: 'signup' });
  });

  it('a save failure says so and Later still works', async () => {
    let calls = 0;
    const { user, api } = await toTransferStep({ [CREATE]: () => (++calls === 1 ? fail(500, 'INTERNAL') : ok(business(), 201)) });
    await user.click(await screen.findByRole('radio', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(creates(api)).toHaveLength(2));
  });

  it('is skipped when the person issues elsewhere', async () => {
    const { api } = await toTransferStep({}, true);
    await waitFor(() => expect(creates(api)).toHaveLength(1));
    expect(screen.queryByText('Do customers pay you by transfer?')).toBeNull();
    expect(creates(api)[0]!.body).toMatchObject({ issuesInvoicesElsewhere: true });
    expect(within(document.body).queryByRole('radio', { name: 'Yes' })).toBeNull();
  });
});
