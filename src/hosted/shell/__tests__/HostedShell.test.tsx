import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { BillingEntitlement } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { Me } from '../../session/me';

/**
 * MUT-426: the floating shell. No sidebar and no header bar: the Reports corner icon, the pill (Home · Income · Expenses ·
 * Customers; MUT-657 put home first, MUT-1430 made it four) with the ✦ Special corner beside Reports and the You island, in that order, over the page. The island carries
 * MUT-425's contract (C3): `?from=` on the way in, the profile-less `/you`, and the lit state on You; plus the exact
 * page to return to (D7).
 */

const EMPTY = ok({ items: [], nextCursor: null });
const LOCKED: BillingEntitlement = { state: 'LOCKED', source: 'TRIAL', tier: 'FREELANCER', until: null };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, body: Me = me([profile(), profile({ id: ORG_B, name: 'Side Studio' })])) {
  stubApi({
    'GET /v1/me': () => ok(body),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => EMPTY,
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
  });
  return renderPortal(path);
}

const island = () => screen.findByRole('link', { name: /^You/ });
const hrefOf = (link: HTMLElement) => link.getAttribute('href');

describe('the floating shell (MUT-426)', () => {
  it('has no sidebar and no header bar, and puts Reports, the pill and the island in reading order', async () => {
    const { container } = portal(`/p/${ORG_A}`);
    const pill = await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    // A page's own header sits inside <main>; only one outside it would be a header bar
    expect(screen.queryAllByRole('banner').filter((header) => !header.closest('main'))).toEqual([]);
    expect(container.querySelectorAll('.hp-chrome')).toHaveLength(1);
    // The chrome is one landmark named for the product, so Reports and the island sit in one (axe region)
    expect(screen.getByRole('navigation', { name: 'MTB3A' })).toBe(container.querySelector('.hp-chrome'));

    const chrome = container.querySelector('.hp-chrome') as HTMLElement;
    // MUT-1389: the profile chip (a button) sits between Reports and the pill; the island is the person's
    const order = [...chrome.querySelectorAll('a, button')].map((el) => el.getAttribute('aria-label') ?? el.textContent);
    expect(order).toEqual(['Reports', 'Special features', 'Profile: Haddad & Partners', 'Home', 'Income', 'Expenses', 'Customers', 'You']);
    expect(within(pill).getAllByRole('link')).toHaveLength(4);
  });

  it('lights exactly one tab', async () => {
    portal(`/p/${ORG_A}/payments`);
    const pill = await screen.findByRole('navigation', { name: 'Sections' });
    const lit = within(pill)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
      .map((link) => link.textContent);
    expect(lit).toEqual(['Income']);
  });

  it('opens the Glance from the corner icon with the page it left, lit there and on no tab (MUT-448)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/payments`);
    await user.click(await screen.findByRole('link', { name: 'Reports' }));
    expect(locationOf(router)).toBe(`/reports?back=${encodeURIComponent(`/p/${ORG_A}/payments`)}`);
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute('aria-current', 'page');
    const pill = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(pill).getAllByRole('link').filter((link) => link.hasAttribute('aria-current'))).toEqual([]);
    // Its second press returns to that page (the You island's rule, MUT-426 D7)
    await user.click(screen.getByRole('link', { name: 'Reports' }));
    expect(locationOf(router)).toBe(`/p/${ORG_A}/payments`);
  });

  it('keeps the Reports icon lit on a profile’s own Reports, the Glance’s drill-down', async () => {
    portal(`/p/${ORG_A}/reports`);
    expect(await screen.findByRole('link', { name: 'Reports' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps the profile the Glance was opened from in the shell, unless it is locked (MUT-448 D8)', async () => {
    const two = me([profile(), profile({ id: ORG_B, name: 'Side Studio' })]);
    portal(`/reports?back=${encodeURIComponent(`/p/${ORG_B}/payments`)}`, two);
    expect(await screen.findByRole('button', { name: 'Profile: All profiles' })).toBeInTheDocument();
    // the shell's profile is the one the island carries to You
    expect(hrefOf(await island())).toMatch(new RegExp(`^/p/${ORG_B}/you/account`));
  });

  it('skips a locked profile for the Glance’s shell, so its pill stays (MUT-448 D8)', async () => {
    const body = { ...me([profile({ billing: LOCKED }), profile({ id: ORG_B, name: 'Side Studio' })]), billingStanding: 'READ_ONLY' } as Me;
    portal(`/reports?back=${encodeURIComponent(`/p/${ORG_A}/payments`)}`, body);
    expect(await screen.findByRole('button', { name: 'Profile: All profiles' })).toBeInTheDocument();
    // the shell's profile is the one the island carries to You
    expect(hrefOf(await island())).toMatch(new RegExp(`^/p/${ORG_B}/you/account`));
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
  });

  describe('the You island', () => {
    it('is the person only: the avatar, labelled You, with no profile name and no ring (MUT-1389)', async () => {
      portal(`/p/${ORG_A}`);
      const link = await island();
      expect(link).toHaveAccessibleName('You');
      expect(link.querySelector('.hp-island-name')).not.toBeInTheDocument();
      const avatar = link.querySelector('.hp-island-avatar') as HTMLElement;
      expect(avatar).toHaveTextContent('NH');
      expect(avatar.style.getPropertyValue('--hp-ring')).toBe('');
    });

    it('shows the reply dot only when given attention (MUT-1384 sets it)', async () => {
      portal(`/p/${ORG_A}`);
      expect((await island()).querySelector('.hp-island-dot')).not.toBeInTheDocument();
    });

    it('carries no back from a section’s own page, where the island returns anyway', async () => {
      portal(`/p/${ORG_A}/payments`);
      expect(hrefOf(await island())).toBe(`/p/${ORG_A}/you/account?from=payments`);
    });

    it('opens You › Account carrying the section and the exact page it was opened from', async () => {
      const { user, router } = portal(`/p/${ORG_A}/clients/c-1`);
      const link = await island();
      expect(link).not.toHaveAttribute('aria-current');
      const back = encodeURIComponent(`/p/${ORG_A}/clients/c-1`);
      expect(hrefOf(link)).toBe(`/p/${ORG_A}/you/account?from=clients&back=${back}`);
      await user.click(link);
      expect(router.state.location.pathname).toBe(`/p/${ORG_A}/you/account`);
    });

    it('is lit on You, and a second press returns to the exact page (D7)', async () => {
      const back = encodeURIComponent(`/p/${ORG_A}/clients/c-1`);
      const { user, router } = portal(`/p/${ORG_A}/you/account?from=clients&back=${back}`);
      const link = await island();
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(hrefOf(link)).toBe(`/p/${ORG_A}/clients/c-1`);
      await user.click(link);
      expect(router.state.location.pathname).toBe(`/p/${ORG_A}/clients/c-1`);
    });

    it('returns to the kept section when back points at another profile', async () => {
      const back = encodeURIComponent(`/p/${ORG_B}/clients/c-1`);
      portal(`/p/${ORG_A}/you/account?from=clients&back=${back}`);
      expect(hrefOf(await island())).toBe(`/p/${ORG_A}/clients`);
    });

    it('returns to the profile home with nothing kept', async () => {
      portal(`/p/${ORG_A}/you/account`);
      expect(hrefOf(await island())).toBe(`/p/${ORG_A}`);
    });

    it('keeps from and back on every part tab of the You page', async () => {
      const back = encodeURIComponent(`/p/${ORG_A}/reports`);
      portal(`/p/${ORG_A}/you/account?from=reports&back=${back}`);
      const parts = await screen.findByRole('navigation', { name: 'You' });
      for (const tab of within(parts).getAllByRole('link')) {
        expect(hrefOf(tab)).toContain('from=reports');
        expect(hrefOf(tab)).toContain(`back=${back}`);
      }
    });

    it('leaves You from any tab', async () => {
      const { user, router } = portal(`/p/${ORG_A}/you/account`);
      const pill = await screen.findByRole('navigation', { name: 'Sections' });
      await user.click(within(pill).getByRole('link', { name: 'Expenses' }));
      expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`);
      expect(await island()).not.toHaveAttribute('aria-current');
    });
  });

  it('shows only the island on a locked profile', async () => {
    const body = { ...me([profile({ billing: LOCKED })]), billingStanding: 'locked' as const };
    portal(`/p/${ORG_A}`, body);
    expect(await island()).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
  });

  describe('with no profile', () => {
    it('shows only the island, linking to the profile-less You page', async () => {
      portal('/', me([]));
      const link = await island();
      expect(link).toHaveAccessibleName('You');
      expect(hrefOf(link)).toBe('/you/account');
      expect(link.querySelector('.hp-island-name')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Profile:/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
    });

    it('is lit on the profile-less You page and leaves it for home', async () => {
      portal('/you/account?from=payments', me([]));
      const link = await island();
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(hrefOf(link)).toBe('/');
    });
  });

  it('names the island and the chip in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(`/p/${ORG_A}`);
    expect(await screen.findByRole('link', { name: 'أنت' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'الملف: Haddad & Partners' })).toBeInTheDocument();
  });
});
