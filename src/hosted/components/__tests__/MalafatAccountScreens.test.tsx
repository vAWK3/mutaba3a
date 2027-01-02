import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { Me } from '../../api/client';
import { payment } from '../../pages/__tests__/fixtures';
import { addPasskeyFlow } from '../../passkeys/addPasskey';
import { passkeySupport } from '../../passkeys/webauthn';

// The card's passkey button only shows where this browser can make one; the ceremony itself is the device's.
vi.mock('../../passkeys/webauthn', async (importOriginal) => ({ ...(await importOriginal<object>()), passkeySupport: vi.fn(() => false) }));
vi.mock('../../passkeys/addPasskey', async (importOriginal) => ({ ...(await importOriginal<object>()), addPasskeyFlow: vi.fn() }));

/**
 * MUT-596: what a Malafat lawyer sees in the portal besides signing in: You › Account › Connected apps, a Malafat
 * firm's members (read-only), "via Malafat" on what Malafat recorded, and the second way in for an account Sign in
 * with Malafat created.
 */

const GRANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONNECTION = { grantId: GRANT, clientName: 'Malafat', tenantId: 'tenant-sader', firmName: 'Sader Law Office', scopes: ['read', 'write'], connectedAt: '2026-11-10T09:00:00.000Z', lastUsedAt: null };

function portal(path: string, routes: Record<string, Handler> = {}, person: Me = me([profile()])) {
  const api = stubApi({ 'GET /v1/me': () => ok(person), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}
const calls = (all: StubRequest[], method: string, path: string) => all.filter((c) => c.method === method && c.url.pathname === path);

function malafatMade(): Me {
  const person = me([profile()]);
  person.user.ownSignIn = false;
  person.user.ownPassword = false;
  return person;
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => localStorage.clear());

describe('which email is which (MUT-1784)', () => {
  const row = async (label: string) => (await screen.findByText(label)).closest('.hp-you-row') as HTMLElement;

  it('signs in with the Barmajiyat address, managed there, while mail goes to MTB3A’s', async () => {
    portal(`/p/${ORG_A}/settings/security`, {}, linked('me@barmajiyat.test'));
    const signIn = await row('Sign-in email');
    expect(signIn).toHaveTextContent('me@barmajiyat.test · Barmajiyat');
    expect(within(signIn).getByRole('button', { name: 'Manage: Sign-in email' })).toBeInTheDocument();
    expect(await row('Mail from MTB3A goes to')).toHaveTextContent(me([profile()]).user.email);
  });

  it('never shows MTB3A’s address as the Barmajiyat one when that isn’t known', async () => {
    portal(`/p/${ORG_A}/settings/security`, {}, linked());
    expect(await row('Sign-in email')).not.toHaveTextContent('@');
  });

  it('is MTB3A’s own address, with nothing to manage, for a person with no Barmajiyat account', async () => {
    portal(`/p/${ORG_A}/settings/security`);
    const signIn = await row('Sign-in email');
    expect(signIn).toHaveTextContent(me([profile()]).user.email);
    expect(within(signIn).queryByRole('button')).not.toBeInTheDocument();
  });

  it('lists each business’s own address, opening its branding', async () => {
    // The person's own business: the harness profile is a Malafat firm, whose branding only its owner edits.
    const shop = profile({ business: true, owned: true, writerOfRecord: null });
    portal(`/p/${ORG_A}/settings/security`, { 'GET /v1/business-brand': () => ok({ contacts: { phone: null, email: 'shop@olive.test', website: null }, tiers: { essential: [], recommended: [] } }) }, me([shop]));
    const list = await screen.findByRole('region', { name: 'Business emails' });
    await waitFor(() => expect(within(list).getByRole('link')).toHaveTextContent('shop@olive.test'));
    expect(within(list).getByRole('link')).toHaveAttribute('href', `/p/${ORG_A}/profiles/${ORG_A}/brand?tab=identity`);
  });
});

const linked = (email?: string): Me => {
  const person = me([profile()]);
  return { ...person, user: { ...person.user, identity: { passkeys: 1, passkeyDoor: true, ...(email ? { email } : {}) } } };
};

describe('Connected apps', () => {
  it('has one row per app and business, each with Manage to that business’s apps (MUT-1784)', async () => {
    const at = '2026-11-10T09:00:00.000Z';
    const items = [{ app: 'DOCS', businesses: [{ profileId: 'b-1', name: 'Haddad Studio', connectedAt: at }, { profileId: 'b-2', name: 'Olive Shop', connectedAt: at }], access: [{ area: 'plan', write: false }] }];
    portal(`/p/${ORG_A}/settings/security?connectedApps=true`, { 'GET /v1/me/business-apps': () => ok({ items }) }, linked());
    const connected = await screen.findByRole('region', { name: 'Connected to a business' });
    expect(within(connected).getAllByRole('listitem')).toHaveLength(2);
    expect(within(connected).getByRole('link', { name: 'Manage: Makhzan · Olive Shop' })).toHaveAttribute('href', 'https://business.brmajiyat.com/?business=b-2&section=apps&from=mtb3a');
  });

  it('says nothing is connected only when both lists are empty (Malafat access off: that list answers 404)', async () => {
    const { user } = portal(`/p/${ORG_A}/settings/security`, { 'GET /v1/me/business-apps': () => ok({ items: [] }) });
    await user.click(await screen.findByRole('button', { name: /^Connected apps/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Connected apps' });
    expect(await within(drawer).findByText('No connected apps.')).toBeInTheDocument();
    expect(within(drawer).queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('lists the apps connected to a business apart from those acting in the person’s name, with no Disconnect', async () => {
    const business = { profileId: ORG_A, name: 'Sader', connectedAt: '2026-11-10T09:00:00.000Z' };
    const items = [
      { app: 'MALAFAT', businesses: [business], access: [{ area: 'clients', write: true }, { area: 'reports', write: false }] },
      { app: 'MTHOOL', businesses: [business], access: [{ area: 'employees', write: true }] },
      { app: 'DOCS', businesses: [business], access: [{ area: 'plan', write: false }] },
    ];
    portal(`/p/${ORG_A}/settings/security?connectedApps=true`, { 'GET /v1/me/business-apps': () => ok({ items }), 'GET /v1/me/connected-apps': () => ok({ items: [CONNECTION] }) });
    const drawer = await screen.findByRole('dialog', { name: 'Connected apps' });
    const connected = await within(drawer).findByRole('region', { name: 'Connected to a business' });
    for (const name of ['Malafat', 'Mthool', 'Makhzan']) expect(within(connected).getByText(new RegExp(`^${name} ·`))).toBeInTheDocument();
    expect(within(connected).getAllByText('Sader')).toHaveLength(3);
    expect(within(connected).getByText('Sees: reports')).toBeInTheDocument();
    expect(within(connected).getByText('Changes: clients')).toBeInTheDocument();
    expect(within(connected).queryByRole('button', { name: /Disconnect/ })).not.toBeInTheDocument();
    // The business page needs a Barmajiyat account, and this person has none.
    expect(within(connected).queryByRole('link')).not.toBeInTheDocument();
    const acting = within(drawer).getByRole('region', { name: 'Acting in your name' });
    expect(within(acting).getByText('Reads and changes')).toBeInTheDocument();
    expect(within(acting).getByRole('button', { name: 'Disconnect: Sader Law Office' })).toBeInTheDocument();
    expect(within(drawer).queryByText('No connected apps.')).not.toBeInTheDocument();
  });

  it('does not call it empty when the business list cannot be read', async () => {
    portal(`/p/${ORG_A}/settings/security?connectedApps=true`, { 'GET /v1/me/business-apps': () => fail(500, 'UNKNOWN') });
    const drawer = await screen.findByRole('dialog', { name: 'Connected apps' });
    expect(await within(drawer).findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
    expect(within(drawer).queryByText('No connected apps.')).not.toBeInTheDocument();
  });

  it('lists Malafat per firm and disconnects it after an in-row confirm', async () => {
    let items = [CONNECTION];
    const { user, api, router } = portal(`/p/${ORG_A}/settings/security`, {
      'GET /v1/me/connected-apps': () => ok({ items }),
      [`DELETE /v1/me/connected-apps/${GRANT}`]: () => {
        items = [];
        return new Response(null, { status: 204 });
      },
    });
    await user.click(await screen.findByRole('button', { name: /^Connected apps/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Connected apps' });
    expect(locationOf(router)).toBe(`/p/${ORG_A}/settings/security?connectedApps=true`);
    expect(within(drawer).getByText('Sader Law Office')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Disconnect: Sader Law Office' }));
    expect(within(drawer).getByText(/Disconnect Malafat from Sader Law Office\?/)).toBeInTheDocument();
    expect(within(drawer).getByText('Malafat stops acting for you in Sader Law Office.')).toBeInTheDocument();
    expect(calls(api.calls, 'DELETE', `/v1/me/connected-apps/${GRANT}`)).toHaveLength(0);
    await user.click(within(drawer).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Malafat is disconnected from Sader Law Office.')).toBeInTheDocument();
    expect(calls(api.calls, 'DELETE', `/v1/me/connected-apps/${GRANT}`)).toHaveLength(1);
    expect(await within(drawer).findByText('No connected apps.')).toBeInTheDocument();
  });

  it('Keep leaves the connection alone', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectedApps=true`, { 'GET /v1/me/connected-apps': () => ok({ items: [CONNECTION] }) });
    await user.click(await screen.findByRole('button', { name: 'Disconnect: Sader Law Office' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Disconnect: Sader Law Office' })).toBeInTheDocument();
    expect(calls(api.calls, 'DELETE', `/v1/me/connected-apps/${GRANT}`)).toHaveLength(0);
  });
});

describe("a Malafat firm's members", () => {
  const FIRM = 'f1111111-1111-4111-8111-111111111111';
  // Malafat manages it even before firm features or delegation are on (`firm` false): the list keys on managedInMalafat.
  const firm = profile({ id: FIRM, name: 'Sader Law Office', firm: false, managedInMalafat: true, role: null, owned: true, type: 'BUSINESS', writerOfRecord: 'MALAFAT' });

  it('lists the seats read-only, with their Malafat role, on the Team page, where the old Members address leads', async () => {
    const { router } = portal(
      `/p/${FIRM}/profiles/${FIRM}/members`,
      {
        'GET /v1/members': () =>
          ok({
            managedInMalafat: true,
            moneyInMtb3a: false,
            items: [
              { name: 'Rana Sader', role: 'OWNER', malafatRole: 'PARTNER', pending: false, you: true },
              { name: 'nadia@sader.law', role: null, malafatRole: 'ASSOCIATE', pending: true, you: false },
            ],
          }),
        'GET /v1/expense-categories': () => ok([]),
        'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
      },
      me([firm, profile()]),
    );
    const list = await screen.findByRole('list', { name: 'Members' });
    expect(locationOf(router)).toBe(`/p/${FIRM}/firm`);
    expect(screen.getByText("This office's name and members are managed in Malafat.")).toBeInTheDocument();
    const [partner, associate] = within(list).getAllByRole('listitem');
    expect(within(partner!).getByText('Partner')).toBeInTheDocument();
    expect(within(partner!).getByText('Owner')).toBeInTheDocument();
    expect(within(associate!).getByText("Associate · hasn't signed in yet")).toBeInTheDocument();
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
    expect(within(list).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invite/i })).not.toBeInTheDocument();
  });

  it('asks nothing for a firm Malafat does not manage', async () => {
    const other = profile({ id: FIRM, name: 'Khatib Accounting', firm: true, managedInMalafat: false, role: 'OWNER', owned: false, type: 'BUSINESS', writerOfRecord: null });
    const { api } = portal(`/p/${FIRM}/you`, { 'GET /v1/expense-categories': () => ok([]), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) }, me([other, profile()]));
    await screen.findByRole('heading', { level: 1 });
    expect(calls(api.calls, 'GET', '/v1/members')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'Members' })).not.toBeInTheDocument();
  });

});

describe('via Malafat', () => {
  it('marks a payment Malafat recorded for the person', async () => {
    const recorded = { ...payment('p1', 'PAY-2026-0001'), origin: 'capture', captureSource: 'malafat' };
    const own = { ...payment('p2', 'PAY-2026-0002'), origin: 'capture', captureSource: 'app' };
    portal(`/p/${ORG_A}/payments`, { 'GET /v1/payments': () => ok({ items: [recorded, own], nextCursor: null }) });
    const row = (await screen.findByText('PAY-2026-0001')).closest('tr')!;
    expect(within(row).getByText('Malafat')).toBeInTheDocument();
    expect(within(row).getByText('Malafat').closest('.badge, [class*="badge"]')).toHaveTextContent('via Malafat');
    const other = screen.getByText('PAY-2026-0002').closest('tr')!;
    expect(within(other).queryByText(/via/)).not.toBeInTheDocument();
  });
});

describe('the second way in', () => {
  it('offers a passkey or a password to an account Sign in with Malafat made, never "if Malafat stops"', async () => {
    portal(`/p/${ORG_A}`, {}, malafatMade());
    const card = (await screen.findByText('Add a second way to sign in')).closest('section')!;
    expect(card).toHaveTextContent('next to Malafat');
    expect(card).not.toHaveTextContent(/stops|down|unavailable/i);
    // MUT-370's card, whose note promises a password, stays away.
    expect(screen.queryByText('Your password still works.')).not.toBeInTheDocument();
  });

  it('Set a password opens Change password with no current password to give', async () => {
    const { user, api } = portal(`/p/${ORG_A}`, { 'POST /v1/me/password': () => ok({}) }, malafatMade());
    await user.click(await screen.findByRole('button', { name: 'Set a password' }));
    const drawer = await screen.findByRole('dialog', { name: 'Set a password' });
    expect(within(drawer).queryByLabelText('Current password')).not.toBeInTheDocument();
    await user.type(within(drawer).getByLabelText('New password'), 'a long enough passphrase');
    await user.click(within(drawer).getByRole('button', { name: /Save|Change/ }));
    await waitFor(() => expect(calls(api.calls, 'POST', '/v1/me/password')).toHaveLength(1));
    expect(calls(api.calls, 'POST', '/v1/me/password')[0]?.body).toEqual({ newPassword: 'a long enough passphrase' });
  });

  it('a passkey past the recent sign-in asks to sign in with Malafat again', async () => {
    vi.mocked(passkeySupport).mockReturnValue(true);
    vi.mocked(addPasskeyFlow).mockResolvedValue({ kind: 'stepUp' });
    const { user } = portal(`/p/${ORG_A}`, {}, malafatMade());
    await user.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in with Malafat again, then add your passkey.');
    vi.mocked(passkeySupport).mockReturnValue(false);
  });

  it('a first password on an old sign-in asks to sign in with Malafat again', async () => {
    const { user } = portal(`/p/${ORG_A}`, { 'POST /v1/me/password': () => fail(403, 'RECENT_SIGN_IN_REQUIRED', { windowMinutes: 10 }) }, malafatMade());
    await user.click(await screen.findByRole('button', { name: 'Set a password' }));
    const drawer = await screen.findByRole('dialog', { name: 'Set a password' });
    await user.type(within(drawer).getByLabelText('New password'), 'a long enough passphrase');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Sign in with Malafat again, then set your password.');
  });

  it('Not now hides it on this device', async () => {
    const view = portal(`/p/${ORG_A}`, {}, malafatMade());
    await view.user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Add a second way to sign in')).not.toBeInTheDocument();
    view.unmount();
    portal(`/p/${ORG_A}`, {}, malafatMade());
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Add a second way to sign in')).not.toBeInTheDocument();
  });

  it('is not shown to a person with a way in of their own', async () => {
    portal(`/p/${ORG_A}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Add a second way to sign in')).not.toBeInTheDocument();
  });

  // MUT-596 + MUT-305: a submitter cannot see Home, so the card sits at the top of Spent for them, and only there.
  describe('for a firm submitter, who lands on Spent', () => {
    const submitterRoutes: Record<string, Handler> = { 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }), 'GET /v1/customers': () => ok({ items: [], nextCursor: null }) };
    const submitterMade = (): Me => {
      const person = me([profile({ firm: true, role: 'SUBMITTER', access: { expenses: 'read-write', customers: 'read', payments: 'none', capture: 'none', summaries: 'none' } })]);
      person.user.ownSignIn = false;
      person.user.ownPassword = false;
      return person;
    };

    it('shows the card on Spent', async () => {
      portal(`/p/${ORG_A}`, submitterRoutes, submitterMade());
      expect(await screen.findByText('Add a second way to sign in')).toBeInTheDocument();
    });

    it('Not now hides it on Spent', async () => {
      const { user } = portal(`/p/${ORG_A}/expenses`, submitterRoutes, submitterMade());
      await user.click(await screen.findByRole('button', { name: 'Not now' }));
      expect(screen.queryByText('Add a second way to sign in')).not.toBeInTheDocument();
    });

    it('is not on Spent for a person who can see Home (it stays on Home, once)', async () => {
      portal(`/p/${ORG_A}/expenses`, submitterRoutes, malafatMade());
      await screen.findByRole('heading', { level: 1, name: 'Expenses' });
      expect(screen.queryByText('Add a second way to sign in')).not.toBeInTheDocument();
    });
  });
});
