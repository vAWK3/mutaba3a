import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import contract from '../../../../../docs/analytics/events.json';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2612 (ADR-793): Matters have their own page, apart from Projects. */

const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000011';
const M2 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000012';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000013';
const C1 = 'cccccccc-cccc-4ccc-8ccc-000000000001';
const stamp = '2026-12-01T00:00:00.000Z';
const project = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, customerId: C1, currency: 'ILS', status: 'ACTIVE', version: 1, createdAt: stamp, updatedAt: stamp, archivedAt: null, startOn: null, endOn: null, notes: null, isMatter: false, externalReference: null, ...extra });
const matter = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ ...project(id, name, { isMatter: true }), customerName: 'Haddad', inMalafat: true, url: null, byCurrency: [], ...extra });
const EMPTY = ok({ items: [], nextCursor: null });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, state: 'CONNECTED' | 'DISCONNECTED' = 'CONNECTED') {
  const connected = state === 'CONNECTED';
  const body = me([profile({ matters: { state, disconnectedOn: connected ? null : '2026-12-14', canCreate: connected } })]);
  body.user.features = ['projects_v2'];
  const items = [
    matter(M1, 'Second branch lease', { url: connected ? 'https://office.malafat.app/m/1' : null, byCurrency: [{ currency: 'ILS', fee: { amount: '1000.00', monthly: false }, collected: '300.00', toCollect: '700.00', expenses: '40.00' }] }),
    matter(M2, 'Advice', { inMalafat: false }),
  ];
  const api = stubApi({
    'GET /v1/me': () => ok(body),
    ...emptyProfileRoutes(),
    'GET /v1/matters': () => ok({ asOf: '2026-12-20', state, disconnectedOn: connected ? null : '2026-12-14', items }),
    'GET /v1/projects': () => ok({ items: [project(P1, 'Office move'), matter(M1, 'Second branch lease')], nextCursor: null }),
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/receivables': () => EMPTY,
    'GET /v1/payments': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
  });
  return { ...renderPortal(path), api };
}

describe('Matters', () => {
  it('lists each matter with its figures, and says which Malafat does not have yet', async () => {
    portal(`/p/${ORG_A}/matters`);
    const table = await screen.findByRole('table', { name: 'Matters' });
    expect(table).toHaveTextContent('Second branch lease');
    expect(table).toHaveTextContent('700');
    expect(within(table).getByText('Not in Malafat yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New matter' })).toBeInTheDocument();
  });

  it('opens a matter with Add expense, Record income and Open in Malafat', async () => {
    portal(`/p/${ORG_A}/matters?matter=${M1}`);
    expect(await screen.findByRole('link', { name: 'Open in Malafat' })).toHaveAttribute('href', 'https://office.malafat.app/m/1');
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record income' })).toBeInTheDocument();
  });

  it('after a disconnect stays readable, with the date, no new matter and no money buttons', async () => {
    portal(`/p/${ORG_A}/matters?matter=${M1}`, 'DISCONNECTED');
    expect(await screen.findByTestId('matter-pane')).toBeInTheDocument();
    expect(screen.getByText(/Malafat disconnected/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New matter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add expense' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in Malafat' })).not.toBeInTheDocument();
  });

  it('an expense added from a matter carries it, and the picker heads Matters and Projects', async () => {
    const user = userEvent.setup();
    portal(`/p/${ORG_A}/matters?matter=${M1}`);
    await user.click(await screen.findByRole('button', { name: 'Add expense' }));
    const picker = await screen.findByRole('combobox', { name: 'Matter or project' });
    await waitFor(() => expect(picker).toHaveValue('Matter: Second branch lease'));
    await user.clear(picker);
    const list = await screen.findByRole('listbox');
    expect(within(list).getByRole('group', { name: 'Matters' })).toHaveTextContent('Second branch lease');
    expect(within(list).getByRole('group', { name: 'Projects' })).toHaveTextContent('Office move');
  });

  it.each([
    ['', 'all'],
    ['?filter=to-collect', 'to_collect'],
    ['?filter=waiting', 'waiting'],
  ])('reports the chip with a value the analytics contract lists (%s)', async (search, filter) => {
    portal(`/p/${ORG_A}/matters${search}`);
    await screen.findByRole('table', { name: 'Matters' });
    expect(trackPortal).toHaveBeenCalledWith('matters_opened', { filter });
    expect(contract.events.matters_opened.properties.filter.values).toContain(filter);
  });

  it('keeps matters out of Projects', async () => {
    portal(`/p/${ORG_A}/projects`);
    expect(await screen.findByText('Office move')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Second branch lease')).not.toBeInTheDocument());
  });
});
