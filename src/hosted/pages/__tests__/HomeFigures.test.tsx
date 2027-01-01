import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ok, fail } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { homeRead, issued, portal } from './businessHomeHarness';

const { trackPortal } = vi.hoisted(() => ({
  trackPortal: vi.fn(async () => {}),
}));
vi.mock('../../analytics/portalAnalytics', async (original) => ({
  ...(await original<typeof import('../../analytics/portalAnalytics')>()),
  trackPortal,
}));

/**
 * MUT-2146 (epic MUT-2131, ADR-641): This month on a business Home. Hidden every time Home opens; the figures are read only
 * on Show, never in the page or the cache while hidden, per currency, never added; Hide, Escape, leaving and the window
 * going to the background all hide them; a late reply shows nothing; staff without income or expense access and a new
 * business don't get the block; analytics never carry an amount.
 */

const ACTIVITY = {
  from: '2026-12-01',
  to: '2026-12-31',
  bucket: 'day',
  asOf: '2026-12-18',
  dataSince: null,
  earlierData: false,
  currencies: [
    { currency: 'USD', received: '1250.00', spent: '0.00', byCategory: [] },
    { currency: 'ILS', received: '86400.00', spent: '61730.50', byCategory: [] },
  ],
  days: [],
  history: [],
} as const;
const WITH_DOCS = () => ok(homeRead({ documents: { status: 'ok', items: [issued(1, '2026-12-10')] } }));
const KEY = 'GET /v1/summaries/activity';
const MAIN = () => screen.getByRole('main');

function ready(options: Parameters<typeof portal>[0] = {}) {
  return portal({ read: WITH_DOCS, routes: { [KEY]: () => ok(ACTIVITY) }, ...options });
}
/** Queries of this block that hold an answer: an observer may keep an empty one while it waits, never one with figures. */
const figuresCache = (queryClient: QueryClient) => queryClient.getQueryCache().findAll({ queryKey: ['p', ORG_A, 'summary', 'home-figures'] }).filter((q) => q.state.data !== undefined);

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('This month, the reveal (MUT-2146)', () => {
  it('opens hidden: no read, no digit, a privacy line and a Show button', async () => {
    const { api } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    expect(within(block).getByRole('button', { name: /Show/ })).toHaveAttribute('aria-expanded', 'false');
    expect(within(block).getByText("Hidden so people near you don't see it")).toBeInTheDocument();
    expect(block.textContent).not.toMatch(/\d/);
    expect(api.count(KEY)).toBe(0);
  });

  it('Show reads this month once and lists each currency on its own side, never added', async () => {
    const { user, api } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    const income = await within(block).findByRole('group', { name: 'Income' });
    const expenses = within(block).getByRole('group', { name: 'Expenses' });
    await waitFor(() => expect(within(income).getAllByRole('link')).toHaveLength(2));
    // main currency first, then the next; no total
    const [first, second] = within(income).getAllByRole('link');
    expect(first!.textContent).toMatch(/86,400\.00/);
    expect(second!.textContent).toMatch(/1,250\.00/);
    await waitFor(() => expect(within(expenses).getAllByRole('link')).toHaveLength(1));
    expect(within(expenses).getByRole('link').textContent).toMatch(/61,730\.50/);
    expect(block.textContent).not.toMatch(/87,650/);
    expect(api.count(KEY)).toBe(1);
    const asked = api.calls.find((c) => c.url.pathname === '/v1/summaries/activity')!;
    expect(asked.url.searchParams.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(within(block).getByRole('button', { name: /Hide/ })).toHaveAttribute('aria-expanded', 'true');
    expect(trackPortal).toHaveBeenCalledWith('home_figures_revealed', {});
  });

  it("each figure opens its page for the month", async () => {
    const { user } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    const income = await within(block).findByRole('group', { name: 'Income' });
    await waitFor(() => expect(within(income).getAllByRole('link').length).toBeGreaterThan(0));
    await waitFor(() => expect(within(within(block).getByRole('group', { name: 'Expenses' })).getAllByRole('link')).toHaveLength(1));
    const href = within(income).getAllByRole('link')[0]!.getAttribute('href')!;
    expect(href).toContain(`/p/${ORG_A}/owed`);
    expect(href).toMatch(/view=received/);
    expect(href).toMatch(/receivedFrom=\d{4}-\d{2}-01/);
    const spent = within(within(block).getByRole('group', { name: 'Expenses' })).getByRole('link').getAttribute('href')!;
    expect(spent).toContain(`/p/${ORG_A}/expenses`);
    expect(spent).toMatch(/currency=ILS/);
  });

  const WITHHELD = 'GET /v1/summaries/withholding';
  const withheld = (rows: number) => ok({ from: '2026-01-01', to: '2026-12-31', rows: rows ? [{ customerId: 'c', customerName: 'Nour', currency: 'ILS', withheld: '1494.70', settled: '29894.00', payments: 3 }] : [], totals: rows ? [{ currency: 'ILS', withheld: '1494.70', settled: '29894.00' }] : [] });
  const withTax = (rows: number) => ready({ features: ['business_home', 'issue_first', 'review_inbox', 'withholding_tax'], routes: { [KEY]: () => ok(ACTIVITY), [WITHHELD]: () => withheld(rows) } });

  it('MUT-2763: a line for what was withheld this year, covered until Show, in no cache before it, and it opens the report', async () => {
    const { user, queryClient } = withTax(1);
    const block = await screen.findByRole('region', { name: 'This month' });
    const line = await within(block).findByRole('group', { name: /^Withholding tax · \d{4}$/, hidden: true });
    expect(within(line).queryByRole('link')).toBeNull();
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('1494.70');
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    const link = await within(line).findByRole('link');
    expect(link.textContent).toMatch(/1,494\.70/);
    expect(link.getAttribute('href')).toMatch(/\/reports\?period=year#withholding$/);
  });

  it('MUT-2763: pressed before the year is known to have any, Show still uncovers the line', async () => {
    let free: () => void = () => {};
    const gate = new Promise<void>((resolve) => (free = resolve));
    const { user } = ready({ features: ['business_home', 'issue_first', 'review_inbox', 'withholding_tax'], routes: { [KEY]: () => ok(ACTIVITY), [WITHHELD]: async () => (await gate, withheld(1)) } as never });
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    free();
    const line = await within(block).findByRole('group', { name: /^Withholding tax/, hidden: true });
    expect((await within(line).findByRole('link')).textContent).toMatch(/1,494\.70/);
  });

  it('MUT-2763: what was withheld can\'t be read: the other figures still show', async () => {
    const { user } = ready({ features: ['business_home', 'issue_first', 'review_inbox', 'withholding_tax'], routes: { [KEY]: () => ok(ACTIVITY), [WITHHELD]: () => ({ status: 500, body: {} }) } as never });
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    expect((await within(block).findAllByRole('link')).length).toBeGreaterThan(0);
    expect(within(block).queryByRole('group', { name: /Withholding tax/, hidden: true })).toBeNull();
  });

  it('MUT-2763: nothing withheld this year: no line', async () => {
    const { api } = withTax(0);
    const block = await screen.findByRole('region', { name: 'This month' });
    await waitFor(() => expect(api.count(WITHHELD)).toBe(1));
    expect(within(block).queryByRole('group', { name: /Withholding tax/, hidden: true })).toBeNull();
  });

  it('Hide takes the digits out of the page and out of the cache', async () => {
    const { user, queryClient } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    await user.click(within(block).getByRole('button', { name: /Hide/ }));
    await waitFor(() => expect(block.textContent).not.toMatch(/\d/));
    expect(MAIN().textContent).not.toMatch(/86,400/);
    expect(figuresCache(queryClient)).toHaveLength(0);
    expect(trackPortal).toHaveBeenCalledWith('home_figures_hidden', { how: 'button' });
    expect(within(block).getByRole('button', { name: /Show/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape hides them, but not while a dialog is open over Home', async () => {
    const { user } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    await user.click(await screen.findByRole('button', { name: 'Record without document' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // the drawer took that Escape; the figures are the last thing it reaches
    expect(within(block).getAllByRole('link').length).toBeGreaterThan(0);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(block.textContent).not.toMatch(/\d/));
    expect(trackPortal).toHaveBeenCalledWith('home_figures_hidden', { how: 'escape' });
  });

  it('hides when the window goes to the background, at once', async () => {
    const { user } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    expect(block.textContent).not.toMatch(/\d/);
    expect(trackPortal).toHaveBeenCalledWith('home_figures_hidden', { how: 'background' });
  });

  it('a page restored from the browser cache starts hidden', async () => {
    const { user } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    expect(block.textContent).not.toMatch(/\d/);
  });

  it('leaving Home and coming back opens hidden again', async () => {
    const { user, router } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    await act(() => router.navigate({ to: `/p/${ORG_A}/expenses` as never }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'This month' })).toBeNull());
    expect(trackPortal).toHaveBeenCalledWith('home_figures_hidden', { how: 'left' });
    await act(() => router.navigate({ to: `/p/${ORG_A}` as never }));
    const again = await screen.findByRole('region', { name: 'This month' });
    expect(again.textContent).not.toMatch(/\d/);
  });

  it('a reply that arrives after hiding shows nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { user, queryClient } = ready({ routes: { [KEY]: async () => (await gate, ok(ACTIVITY)) } });
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    release();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(block.textContent).not.toMatch(/\d/);
    expect(figuresCache(queryClient)).toHaveLength(0);
    expect(within(block).getByRole('button', { name: /Show/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('a failed read is one row with Try again, and Try again is not a second reveal', async () => {
    let fails = true;
    const { user } = ready({ routes: { [KEY]: () => (fails ? fail(500, 'INTERNAL') : ok(ACTIVITY)) } });
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    const row = await within(block).findByRole('status');
    expect(row).toHaveTextContent("Couldn't load");
    fails = false;
    await user.click(within(row).getByRole('button', { name: 'Try again' }));
    await within(block).findAllByRole('link');
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'home_figures_revealed')).toHaveLength(1);
  });

  it('nothing this month reads zero in the main currency', async () => {
    const { user } = ready({ routes: { [KEY]: () => ok({ ...ACTIVITY, currencies: [] }) } });
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await waitFor(() => expect(within(block).getAllByRole('link')).toHaveLength(2));
    expect(within(block).getAllByRole('link').map((l) => l.textContent)).toEqual([expect.stringMatching(/0\.00/), expect.stringMatching(/0\.00/)]);
  });

  it('is not drawn for staff who can read neither income nor expenses, nor for a new business', async () => {
    ready({ access: { payments: 'none', expenses: 'none' } });
    await screen.findByRole('region', { name: 'Needs you' });
    expect(screen.queryByRole('region', { name: 'This month' })).toBeNull();
  });

  it('is not drawn for a new business (the Home read has no documents, bills or customers)', async () => {
    portal({ routes: { [KEY]: () => ok(ACTIVITY) } });
    await screen.findByRole('region', { name: 'Needs you' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'This month' })).toBeNull());
  });

  it('draws no amount in an analytics event', async () => {
    const { user } = ready();
    const block = await screen.findByRole('region', { name: 'This month' });
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await within(block).findAllByRole('link');
    await user.click(within(block).getByRole('button', { name: /Hide/ }));
    const sent = JSON.stringify(trackPortal.mock.calls.filter((c) => String((c as unknown[])[0]).startsWith('home_figures')));
    expect(sent).not.toMatch(/\d/);
  });
});
