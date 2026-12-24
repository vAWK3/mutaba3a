import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { locationOf, me, ok, fail, profile, renderPortal, stubApi, emptyProfileRoutes, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { rateText } from '../conversionsPlace';

/** MUT-2550: Currency exchange as a place behind portal_nav: gave, got, rate, search, add, edit, delete with Undo. */

const access = { payments: 'read-write', expenses: 'read-write', capture: 'read-write' };
const business = (over = {}) => profile({ type: 'BUSINESS', owned: true, access, ...over });

const conversion = (over: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-0000000000c1', occurredOn: '2026-12-18', amount: '2000.00', currency: 'USD', toAmount: '7240.00', toCurrency: 'ILS', notes: null, version: 1, createdAt: '2026-12-18T10:00:00.000Z', updatedAt: '2026-12-18T10:00:00.000Z', ...over,
});
const ITEMS = [conversion({}), conversion({ id: '00000000-0000-4000-8000-0000000000c2', occurredOn: '2026-12-02', amount: '3940.00', currency: 'ILS', toAmount: '1000.00', toCurrency: 'EUR', notes: 'Trip' })];

function api(features: string[], p = business(), extra: Record<string, Handler> = {}) {
  const signedIn = me([p]);
  signedIn.user.features = features;
  return stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(signedIn),
    'GET /v1/conversions': () => ok({ items: ITEMS, nextCursor: null }),
    'GET /v1/conversions/00000000-0000-4000-8000-0000000000c1': () => ok(ITEMS[0]),
    'DELETE /v1/conversions/00000000-0000-4000-8000-0000000000c1': () => new Response(null, { status: 204 }),
    ...extra,
  });
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

const ON = ['portal_nav'];
const PATH = `/p/${ORG_A}/conversions`;
const table = () => screen.findByRole('table', { name: 'Currency exchange' });

describe('Currency exchange place', () => {
  it('works out the rate as the drawer does', () => {
    expect(rateText(ITEMS[0] as never)).toBe('1 USD = 3.6200 ILS');
    expect(rateText(conversion({ amount: '0.00' }) as never)).toBeNull();
  });

  it('shows gave, got, the rate and the date, and searches', async () => {
    api(ON);
    const { user, router } = renderPortal(PATH);
    const list = await table();
    for (const header of ['Date', 'Gave', 'Got', 'Rate']) expect(within(list).getByRole('columnheader', { name: header })).toBeInTheDocument();
    expect(within(list).getByText('1 USD = 3.6200 ILS')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Search exchanges'), 'trip');
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Currency exchange' })).queryByText('1 USD = 3.6200 ILS')).toBeNull());
    expect(locationOf(router)).toContain('q=trip');
  });

  it('adds from the button', async () => {
    api(ON);
    const { user } = renderPortal(PATH);
    await user.click(await screen.findByTestId('conversion-add'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('takes a deleted exchange away at once, and Undo brings it back with nothing sent', async () => {
    const server = api(ON);
    const { user } = renderPortal(`${PATH}?conversion=00000000-0000-4000-8000-0000000000c1`);
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Currency exchange' })).queryByText('1 USD = 3.6200 ILS')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await within(await table()).findByText('1 USD = 3.6200 ILS')).toBeInTheDocument();
    expect(server.count('DELETE /v1/conversions/00000000-0000-4000-8000-0000000000c1')).toBe(0);
  });

  it('offers nothing to change to someone who reads only', async () => {
    api(ON, business({ access: { payments: 'read', expenses: 'read', capture: 'read' } }));
    renderPortal(PATH);
    await table();
    expect(screen.queryByTestId('conversion-add')).toBeNull();
  });

  it('says there are none', async () => {
    api(ON, business(), { 'GET /v1/conversions': () => ok({ items: [], nextCursor: null }) });
    renderPortal(PATH);
    expect(await screen.findByText('No exchanges yet.')).toBeInTheDocument();
  });

  it('shows a failed read', async () => {
    api(ON, business(), { 'GET /v1/conversions': () => fail(500, 'INTERNAL') });
    renderPortal(PATH);
    expect(await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 8000 })).toBeInTheDocument();
  }, 10_000);

  it('is the old list when the switch is off', async () => {
    api([]);
    renderPortal(PATH);
    await table();
    expect(screen.queryByPlaceholderText('Search exchanges')).toBeNull();
  });

  it('is not the place for a submitter', async () => {
    api(ON, business({ role: 'SUBMITTER' }));
    const { router } = renderPortal(PATH);
    await waitFor(() => expect(router.state.location.pathname).not.toBe(PATH));
  });
});
