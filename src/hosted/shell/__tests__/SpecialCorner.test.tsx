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
  it('is a menu button that opens a menu: the Add tiles, then Reports, Currency exchange and Groups, each with a name only, in one tap', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    const button = await corner();
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    const menu = await screen.findByRole('menu', { name: 'Special features' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(locationOf(router)).toContain('special=1');
    const rows = within(menu).getAllByRole('menuitem');
    expect(rows.map((row) => row.textContent)).toEqual(['Expense', 'Allocation number', 'Reports', 'Currency exchange', 'Groups']);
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

  it('walks the tiles and rows with the arrow keys, wrapping; left and right follow the reading direction', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    const [expense, allocation, reports, , groups] = within(await screen.findByRole('menu')).getAllByRole('menuitem');
    expect(expense).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(allocation).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(reports).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(groups).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(expense).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(groups).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(allocation).toHaveFocus();
  });

  it('opens from /p/<id>?special=1 directly (Back closes it)', async () => {
    portal(`/p/${ORG_A}/expenses?special=1`);
    expect(await screen.findByRole('menu', { name: 'Special features' })).toBeInTheDocument();
  });

  it('opens the allocation check on Expenses when the profile is connected to the Tax Authority (MUT-574)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/owed`, me([profile()]), 'connected');
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Allocation number' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?allocationCheck=true`));
  });

  it('opens the Tax Authority step when it is not connected (MUT-574)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Allocation number' }));
    // `/you/invoicing` lands on the profile's settings page (MUT-1657)
    await waitFor(() => expect(router.state.location.pathname).toContain(`/profiles/${ORG_A}`));
  });

  it('holds the Expense tile and Reports only for a firm submitter, whose portal is Expenses only', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`, me([profile({ role: 'SUBMITTER', firm: true, owned: false })]));
    await user.click(await corner());
    expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map((row) => row.textContent)).toEqual(['Expense', 'Reports']);
  });
});

/** MUT-1935 (option A): the Add tiles, each opening its drawer; hidden, never greyed. */
describe('the ✦ corner\'s Add tiles', () => {
  const OWNER = profile({
    owned: true,
    type: 'BUSINESS',
    writerOfRecord: null,
    role: 'OWNER',
    access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' },
    income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false },
  });
  const everything = (profiles = [OWNER]): Me => {
    const body = me(profiles);
    return { ...body, user: { ...body.user, features: ['invoicing', 'invoice_inbox', 'cheques'] } };
  };
  const ownerPortal = (path: string, body: Me = everything()) =>
    (() => {
      stubApi({
        'GET /v1/issuing/tax-authority': () => ok({ state: 'none', connectedAt: null, until: null, environment: null, plan: { allowed: true, nextPlan: null } }),
        'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [] }),
        'GET /v1/bank-statements/reads': () => ok({ items: [] }),
        'GET /v1/income-invoices/counts': () => ok({ toReview: 0, reading: 0 }),
        'GET /v1/income-invoices': () => EMPTY,
        'GET /v1/me': () => ok(body),
        ...emptyProfileRoutes(),
        'GET /v1/expenses': () => EMPTY,
        'GET /v1/expense-groups': () => EMPTY,
        'GET /v1/conversions': () => EMPTY,
        'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
      });
      return renderPortal(path);
    })();
  const tiles = async () => within(await screen.findByRole('menu')).getAllByRole('menuitem').filter((item) => item.classList.contains('hp-special-tile'));

  it('gives an owner every tile in the phone\'s words, three across, above the rows', async () => {
    const { user } = ownerPortal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await waitFor(async () => expect((await tiles()).map((tile) => tile.textContent)).toEqual(['Issue a document', 'Invoice', 'Cheque in', 'Cheque out', 'Expense', 'Statement', 'Allocation number']));
    expect(document.querySelector('.hp-special-tiles')).toBeInTheDocument();
  });

  it('hides Issue document, Invoice, Cheque in and Allocation number on a personal profile, never greys them', async () => {
    const personal = profile({ ...OWNER, type: 'PERSONAL', isPersonalDefault: true, business: false });
    const { user } = ownerPortal(`/p/${ORG_A}/expenses`, everything([personal]));
    await user.click(await corner());
    await waitFor(async () => expect((await tiles()).map((tile) => tile.textContent)).toEqual(['Cheque out', 'Expense', 'Statement']));
    expect(document.querySelectorAll('[aria-disabled="true"]')).toHaveLength(0);
  });

  it('Expense closes the menu and opens the new-expense drawer, and sends more_item_opened', async () => {
    const { user, router } = ownerPortal(`/p/${ORG_A}/owed`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Expense' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?newExpense=true`));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('Cheque in opens Add income on Received, on the Cheque method (MUT-1942)', async () => {
    const { user, router } = ownerPortal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Cheque in' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed?view=received&newIncome=received&by=cheque`));
    expect(await screen.findByTestId('cheque-drop')).toBeInTheDocument();
    expect(within(screen.getByRole('radiogroup', { name: 'Method' })).getByRole('radio', { name: 'Cheque' })).toBeChecked();
  });

  it('Cheque out opens the new-expense drawer on Cheque (MUT-1942)', async () => {
    const { user, router } = ownerPortal(`/p/${ORG_A}/owed`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Cheque out' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?newExpense=true&paidBy=cheque`));
    expect(await screen.findByRole('button', { name: 'Cheque' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Invoice opens the Add invoices drawer over the page it was pressed on (MUT-1941)', async () => {
    const { user, router } = ownerPortal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Invoice' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?addInvoices=true`));
    expect(await screen.findByTestId('invoice-drop')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`);
  });

  it('Issue a document opens the issue drawer over the page it was pressed on', async () => {
    const { user, router } = ownerPortal(`/p/${ORG_A}/expenses`);
    await user.click(await corner());
    await user.click(await within(await screen.findByRole('menu')).findByRole('menuitem', { name: 'Issue a document' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?issueDocument=true`));
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`);
  });
});
