import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { Me } from '../../session/me';

/**
 * MUT-1430 (ADR-486): the ✦ Special corner. A button that opens a menu (Reports is its first row, MUT-1661) (never a page): rows with an icon,
 * a name and one line. `?special=1` holds it open so Back closes it; Escape and a tap outside close it with focus back on
 * the corner; the arrow keys walk the rows.
 */

const EMPTY = ok({ items: [], nextCursor: null });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, body: Me = me([profile()]), taxAuthority: 'none' | 'connected' = 'none') {
  stubApi({
    'GET /v1/issuing/tax-authority': () => ok({ state: taxAuthority, connectedAt: null, until: null, environment: null, plan: { allowed: true, nextPlan: null } }),
    'GET /v1/me': () => ok(body),
    ...emptyProfileRoutes(),
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
    'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
  });
  return renderPortal(path);
}

const corner = () => screen.findByRole('button', { name: 'Special features' });

describe('the ✦ Special corner', () => {
  it('is a menu button that opens a menu of Reports, Currency exchange, Allocation number and Groups, each with a name (and one line, except Reports), in one tap', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    const button = await corner();
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    const menu = await screen.findByRole('menu', { name: 'Special features' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(locationOf(router)).toContain('special=1');
    const rows = within(menu).getAllByRole('menuitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Reports',
      "Currency exchangeLog a currency trade at the bank's rate",
      'Allocation numberCheck with the Tax Authority',
      "GroupsKeep a trip's or a project's spending together",
    ]);
    expect(rows[0]).toHaveFocus();
  });

  it('opens Reports (the Glance) from its row with the page it was pressed on, lit there, and a second press returns (MUT-1661)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Reports' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/reports?back=${encodeURIComponent(`/p/${ORG_A}/expenses`)}`));
    await user.click(await corner());
    const row = within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Reports' });
    expect(row).toHaveAttribute('aria-current', 'page');
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
  });

  it('has no /special page: it opens as a key on the page it is on', async () => {
    const { user, router } = portal(`/p/${ORG_A}/owed`);
    await user.click(await corner());
    await screen.findByRole('menu');
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/owed`);
  });

  it('opens Currency exchange from its row and closes', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Currency exchange/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/conversions`));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on Escape with focus back on the corner, on a second press and on a tap outside', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    const button = await corner();
    await user.click(button);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(button).toHaveFocus();

    await user.click(button);
    await screen.findByRole('menu');
    await user.click(button);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    await user.click(button);
    await screen.findByRole('menu');
    await user.click(document.querySelector('.hp-sheet-scrim') as HTMLElement);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('walks the rows with the arrow keys, wrapping', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    const [reports, exchange, , groups] = within(await screen.findByRole('menu')).getAllByRole('menuitem');
    expect(reports).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(groups).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(reports).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(exchange).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(groups).toHaveFocus();
  });

  it('opens from /p/<id>?special=1 directly (Back closes it)', async () => {
    portal(`/p/${ORG_A}/expenses?special=1`);
    expect(await screen.findByRole('menu', { name: 'Special features' })).toBeInTheDocument();
  });

  it('opens the allocation check on Expenses when the profile is connected to the Tax Authority (MUT-574)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`, me([profile()]), 'connected');
    await user.click(await corner());
    const row = within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Allocation number/ });
    await waitFor(() => expect(row.getAttribute('href')).toContain('allocationCheck=true'));
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toContain('allocationCheck=true'));
  });

  it('opens the Tax Authority step when it is not connected (MUT-574)', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    const row = within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Allocation number/ });
    expect(row.getAttribute('href')).toContain('/you/invoicing');
    expect(row.getAttribute('href')).toContain('step=taxAuthority');
  });

  it('holds only Reports for a firm submitter, whose portal is Expenses only', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`, me([profile({ role: 'SUBMITTER', firm: true, owned: false })]));
    await user.click(await corner());
    expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map((row) => row.textContent)).toEqual(['Reports']);
  });
});
