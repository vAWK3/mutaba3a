import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-1806: the welcome mail's `/start/<client|income|owed>?from=welcome`. One entry for every recipient; it replaces
 * itself with the first profile's page, the add drawer open, and counts `welcome_mail_step_opened` once.
 */
const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackWelcomeStepOpened: track }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The person's own profile, as a new account's: they own it and can record income and expenses. */
const OWN = profile({ owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write', bills: 'read-write' }, income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false } });

function signedIn(profiles: Parameters<typeof me>[0] = [OWN]) {
  return stubApi({
    'GET /v1/me': () => ok(me(profiles)),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok({ items: [], nextCursor: null }),
  });
}

describe('/start/$step (MUT-1806)', () => {
  it.each([
    ['client', `/p/${ORG_A}/clients`, 'newClient'],
    ['income', `/p/${ORG_A}/owed`, 'newIncome=received'],
    ['owed', `/p/${ORG_A}/owed`, null],
  ] as const)('%s: replaces itself with the first profile’s page and counts the open once', async (step, path, key) => {
    signedIn();
    const { router } = renderPortal(`/start/${step}?from=welcome`);
    await waitFor(() => expect(locationOf(router)).toContain(path));
    if (key) expect(locationOf(router)).toContain(key);
    else expect(locationOf(router)).not.toContain('newIncome');
    expect(locationOf(router)).not.toContain('from=welcome');
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(step);
  });

  it.each([
    ['client', 'Add client'],
    ['income', 'Record income'],
  ] as const)('%s: the add drawer is open on arrival', async (step) => {
    signedIn();
    renderPortal(`/start/${step}?from=welcome`);
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 });
    expect(dialog).toBeInTheDocument();
  });

  it('counts nothing without ?from=welcome', async () => {
    signedIn();
    const { router } = renderPortal('/start/owed');
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_A}/owed`));
    expect(track).not.toHaveBeenCalled();
  });

  it('an unknown step lands on / (the first profile’s home) and counts nothing', async () => {
    signedIn();
    const { router } = renderPortal('/start/nope?from=welcome');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(track).not.toHaveBeenCalled();
  });

  it('signed out: sign-in first, with the same /start address to come back to', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal('/start/client?from=welcome');
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in?next=%2Fstart%2Fclient%3Ffrom%3Dwelcome');
    expect(track).not.toHaveBeenCalled();
  });

  it('an account with no profile gets the no-profile state, not a crash', async () => {
    signedIn([]);
    renderPortal('/start/client?from=welcome');
    expect(await screen.findByText("You don't have a profile yet")).toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
  });
});
