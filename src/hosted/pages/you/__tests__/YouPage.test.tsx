import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { BillingEntitlement, Me } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';

/**
 * MUT-425: the You page replaces the profile switcher and the account menu; each row opens today's drawer by its URL key.
 * MUT-1389 (Model 2): the page is the person's only (Account · Notifications · App · Help); the profiles and what belongs to
 * a profile are the chip's sheet (ProfileSheet.test). `?from=` stays only for the island's way back.
 */

const TERMS_URL = 'https://mutaba3a.example/terms';
const DAY = 24 * 60 * 60 * 1000;
const ent = (state: BillingEntitlement['state'], source: BillingEntitlement['source'], until: string | null = null): BillingEntitlement => ({ state, source, tier: 'FREELANCER', until });

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });
const studio = profile({ id: ORG_B, name: 'Nour Studio', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null });

function portal(path: string, account: Me = me([personal, studio])) {
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account) });
  return renderPortal(path);
}

const part = (name: string) => screen.getByRole('navigation', { name: 'You' }).querySelector(`[aria-current="page"]`)?.textContent === name;

afterEach(() => vi.unstubAllGlobals());

describe('the You page (MUT-425, MUT-1389: the person only)', () => {
  it('opens on Account, with the person in the header and Account · Notifications · App · Help as links; no Profiles part', async () => {
    portal(`/p/${ORG_A}/you/account`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Nour Haddad' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByText('nour@firm.ps')).toHaveAttribute('dir', 'ltr');
    const tabs = within(screen.getByRole('navigation', { name: 'You' })).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Account', 'Notifications', 'App', 'Help']);
    expect(part('Account')).toBe(true);
  });

  it('still opens when Get started answers without steps (a page of items from a stub), with no Get started part', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(me([personal, studio])), 'GET /v1/me/get-started': () => ok({ items: [], nextCursor: null }) });
    renderPortal(`/p/${ORG_A}/you/account`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Nour Haddad' })).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'You' })).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Account', 'Notifications', 'App', 'Help']);
  });

  it('holds no profile rows: they are the chip’s sheet (MUT-1389 AC6)', async () => {
    portal(`/p/${ORG_B}/you/account`);
    await screen.findByRole('heading', { level: 1, name: 'Nour Haddad' });
    expect(screen.queryByRole('button', { name: /Manage profiles/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New profile/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Profile:/ })).not.toBeInTheDocument();
  });

  describe('Help (MUT-1389)', () => {
    it('lists the portal’s guides, each opening in its drawer by URL, with no Ask while the server has no support', async () => {
      const { user, router } = portal(`/p/${ORG_A}/you/help`);
      const group = await screen.findByRole('region', { name: 'Guides' });
      expect(part('Help')).toBe(true);
      const rows = await within(group).findAllByRole('button');
      expect(rows.length).toBeGreaterThan(0);
      expect(screen.queryByText(/Ask for help|Your questions/)).not.toBeInTheDocument();
      await user.click(rows[0]);
      expect(locationOf(router)).toMatch(/\/you\/help\?guide=[a-z0-9-]+/);
    });

    it('works signed out on this device, where the guides are static content', async () => {
      portal('/you/help', me([]));
      expect(await screen.findByRole('region', { name: 'Guides' })).toBeInTheDocument();
    });
  });

  describe('the old Profiles address (MUT-1389 AC5)', () => {
    it.each([`/p/${ORG_A}/you/profiles`, `/p/${ORG_A}/you`])('%s opens the profile with the chip’s sheet', async (path) => {
      const { router } = portal(path);
      expect(await screen.findByRole('dialog', { name: 'Profiles' })).toBeInTheDocument();
      expect(locationOf(router)).toBe(`/p/${ORG_A}?profiles=1`);
    });

    it('without a profile there is no sheet: /you/account', async () => {
      const { router } = portal('/you', me([]));
      await waitFor(() => expect(locationOf(router)).toBe('/you/account'));
    });
  });

  describe('the island (MUT-426 C3, MUT-1389)', () => {
    it('carries the section the person is in, and the part tabs pass it on', async () => {
      const { user, router } = portal(`/p/${ORG_B}/payments`);
      await user.click(await screen.findByRole('link', { name: 'You' }));
      await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/you/account?from=payments`));
      await user.click(screen.getByRole('link', { name: 'Notifications' }));
      await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/you/notifications?from=payments`));
      expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'You' })).toHaveAttribute('aria-current', 'page');
    });

    it('keeps from across a drawer opening and closing', async () => {
      const { user, router } = portal(`/p/${ORG_A}/you/account?from=expenses`);
      await user.click(await screen.findByRole('button', { name: /Change password/ }));
      expect(locationOf(router)).toContain('changePassword=true');
      await user.click(await screen.findByRole('button', { name: 'Close' }));
      await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/you/account?from=expenses`));
    });
  });

  describe('Account', () => {
    it.each([
      ['Billing', 'billing=true'],
      ['Your data', 'yourData=true'],
      ['Change password', 'changePassword=true'],
    ])('%s opens its drawer by URL', async (name, key) => {
      const { user, router } = portal(`/p/${ORG_A}/you/account`);
      await user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
      expect(locationOf(router)).toContain(key);
    });

    it('shows the trial on Billing (eng review D6), and only one row for signing out or closing, last (MUT-333)', async () => {
      const trial = me([{ ...personal, billing: ent('ACTIVE', 'TRIAL', new Date(Date.now() + 9.5 * DAY).toISOString()) }]);
      const { user, router } = portal(`/p/${ORG_A}/you/account`, trial);
      expect(await screen.findByRole('button', { name: /^Billing/ })).toHaveTextContent('10 days left in your free trial');
      expect(screen.queryByRole('button', { name: /^Sign out/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Close my account/ })).toBeNull();
      const rows = Array.from(document.querySelectorAll('.hp-you-row'));
      expect(rows[rows.length - 1]).toHaveTextContent('Sign out or close account');
      await user.click(screen.getByRole('link', { name: /^Sign out or close account/ }));
      await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/you/account/end`));
    });

    it('the second screen holds Sign out and Close my account, the close one as its own danger row (MUT-333)', async () => {
      const { user, router } = portal(`/p/${ORG_A}/you/account/end`);
      expect(await screen.findByRole('button', { name: /^Sign out$/ })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^Close my account/ }));
      expect(locationOf(router)).toContain('closeAccount=true');
    });
  });

  describe('App', () => {
    it('heads App with the product wordmark, since the chrome has none (MUT-426 D3)', async () => {
      portal(`/p/${ORG_A}/you/app`);
      const main = await screen.findByRole('main');
      expect(await within(main).findByRole('img', { name: 'MTB3A' })).toBeInTheDocument();
    });

    it('has Language, then Terms in a new tab and the phone apps last', async () => {
      vi.stubGlobal('__TERMS_URL__', TERMS_URL);
      portal(`/p/${ORG_A}/you/app`);
      expect(await screen.findByRole('group', { name: 'Language' })).toBeInTheDocument();
      const terms = screen.getByRole('link', { name: /Terms of service/ });
      expect(terms).toHaveAttribute('href', `${TERMS_URL}?lang=en`);
      expect(terms).toHaveAttribute('target', '_blank');
      const links = screen.getAllByRole('link').filter((a) => a.classList.contains('hp-you-row'));
      expect(links.slice(-2).map((a) => a.textContent)).toEqual([expect.stringMatching(/Get the iPhone app/), expect.stringMatching(/Get the Android app/)]);
    });

    it('carries Malafat on an eligible business profile only', async () => {
      portal(`/p/${ORG_B}/you/app`);
      expect(await screen.findByRole('switch', { name: 'Show Malafat suggestions' })).toBeInTheDocument();
    });

    it('carries no Malafat on a personal profile', async () => {
      portal(`/p/${ORG_A}/you/app`);
      await screen.findByRole('group', { name: 'Language' });
      expect(screen.queryByText(/Malafat/)).toBeNull();
    });
  });

  it('a LOCKED profile still opens the You page, under the locked banner (eng E1, D7)', async () => {
    const locked = { ...me([{ ...personal, billing: ent('LOCKED', 'TRIAL') }]), billingStanding: 'locked' as const };
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(locked), 'GET /v1/billing': () => ok(null) });
    const { user, router } = renderPortal(`/p/${ORG_A}/you/account`);
    expect(await screen.findByRole('region', { name: 'Your plan' })).toHaveTextContent('Subscribe or download your records');
    const row = screen.getAllByRole('button', { name: /^Billing/ }).find((b) => b.classList.contains('hp-you-row'))!;
    expect(row).toHaveTextContent('Locked');
    await user.click(row);
    expect(locationOf(router)).toContain('billing=true');
  });

  it('works without a profile at /you (eng D3): someone with none still reaches their account', async () => {
    const { user, router } = portal('/you/account', me([]));
    await user.click(await screen.findByRole('button', { name: /Change password/ }));
    expect(locationOf(router)).toContain('/you/account?changePassword=true');
  });
});
