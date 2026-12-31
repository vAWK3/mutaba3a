import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1457 (ADR-475, epic MUT-1462): Projects in the portal, with `projects_v2` on: the list, a project's page with its
 * figures per currency, archive and Bring back, the Groups addresses (now Events), and the ✦ row.
 */

const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
const stamp = '2026-12-01T00:00:00.000Z';
const project = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, customerId: null, currency: 'ILS', status: 'ACTIVE', version: 1, createdAt: stamp, updatedAt: stamp, archivedAt: null, startOn: null, endOn: null, notes: null, ...extra });
const EMPTY = ok({ items: [], nextCursor: null });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function withProjects(features: string[] = ['projects_v2']) {
  const body = me([profile()]);
  body.user.features = features;
  return body;
}

function portal(path: string, routes: Record<string, () => Response | Promise<Response>> = {}) {
  const projects = [project(P1, 'Jordan trip'), project(P2, 'Old batch', { status: 'ARCHIVED', archivedAt: stamp })];
  const api = stubApi({
    'GET /v1/me': () => ok(withProjects()),
    ...emptyProfileRoutes(),
    'GET /v1/projects': () => ok({ items: projects, nextCursor: null }),
    [`GET /v1/projects/${P1}`]: () => ok(projects[0]),
    [`GET /v1/summaries/projects/${P1}`]: () =>
      ok({
        projectId: P1,
        currency: 'ILS',
        kind: 'NONE',
        agreed: null,
        monthly: null,
        byCurrency: [
          { currency: 'ILS', income: '1000.00', expenses: '300.00', left: '700.00', owed: '200.00' },
          { currency: 'USD', income: null, expenses: '50.00', left: null, owed: '0.00' },
        ],
      }),
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
    [`POST /v1/projects/${P1}/archive`]: () => ok({ ...projects[0], status: 'ARCHIVED', archivedAt: stamp, version: 2 }),
    [`POST /v1/projects/${P2}/unarchive`]: () => ok({ ...projects[1], status: 'ACTIVE', archivedAt: null, version: 2 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('Projects (projects_v2 on)', () => {
  it('lists active projects and keeps archived ones behind "Archived (n)"', async () => {
    const { user } = portal(`/p/${ORG_A}/projects`);
    expect(await screen.findByText('Jordan trip')).toBeInTheDocument();
    expect(screen.queryByText('Old batch')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(await screen.findByText('Old batch')).toBeInTheDocument();
  });

  it('Bring back sends the unarchive call', async () => {
    const { user, api } = portal(`/p/${ORG_A}/projects`);
    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Bring back' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === `/v1/projects/${P2}/unarchive`)).toBe(true));
  });

  it('a project page shows each currency apart, never a sum, and no Left for a currency with no income', async () => {
    portal(`/p/${ORG_A}/projects/${P1}`);
    const ils = await screen.findByRole('region', { name: 'ILS' });
    expect(within(ils).getByText('Left')).toBeInTheDocument();
    expect(ils).toHaveTextContent('700');
    const usd = await screen.findByRole('region', { name: 'USD' });
    expect(within(usd).getByText('Expenses')).toBeInTheDocument();
    expect(within(usd).queryByText('Left')).not.toBeInTheDocument();
    expect(within(usd).queryByText('Income')).not.toBeInTheDocument();
  });

  it('a project with no customer offers Log expense first', async () => {
    portal(`/p/${ORG_A}/projects/${P1}`);
    expect(await screen.findByRole('button', { name: 'Log expense' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record income' })).not.toBeInTheDocument();
  });

  // MUT-2472: GroupsGone and its redirect to projects are gone; the old addresses open the event (ExpenseGroups.test.tsx)
  it('the old Groups addresses open the Events pages, not Projects', async () => {
    const GROUP = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001';
    const { router } = portal(`/p/${ORG_A}/expenses/groups/${GROUP}`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/events/${GROUP}`));
    const list = portal(`/p/${ORG_A}/expenses/groups`);
    await waitFor(() => expect(locationOf(list.router)).toBe(`/p/${ORG_A}/events`));
  });

  it('the ✦ menu reads Projects where Groups was', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await screen.findByRole('button', { name: 'Special features' }));
    const menu = await screen.findByRole('menu', { name: 'Special features' });
    expect(within(menu).getByRole('menuitem', { name: 'Projects' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Groups' })).not.toBeInTheDocument();
  });

  it('MUT-2595: a late Owed on a project page carries the late mark, another does not', async () => {
    const owed = (n: number, title: string, status: string) => ({ id: `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${n}`, title, status, gross: '100.00', currency: 'ILS', customerId: null, projectId: P1, dueDate: '2026-09-30', origin: 'ADJUSTMENT' });
    portal(`/p/${ORG_A}/projects/${P1}`, {
      'GET /v1/receivables': () => ok({ items: [owed(1, 'First', 'OVERDUE'), owed(2, 'Second', 'PENDING')], nextCursor: null }),
      'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
      'GET /v1/payments': () => ok({ items: [], nextCursor: null }),
    });
    const rows = await screen.findAllByTestId('project-entry');
    const rowOf = (title: string) => rows.find((r) => r.textContent?.includes(title))!;
    expect(within(rowOf('First')).getByTestId('project-entry-late')).toHaveTextContent('Late');
    expect(within(rowOf('Second')).queryByTestId('project-entry-late')).toBeNull();
  });
});

describe('Projects (projects_v2 off)', () => {
  it('the ✦ menu still reads Groups, as today', async () => {
    stubApi({ 'GET /v1/me': () => ok(withProjects([])), ...emptyProfileRoutes(), 'GET /v1/expenses': () => EMPTY, 'GET /v1/expense-groups': () => EMPTY, 'GET /v1/conversions': () => EMPTY });
    const { user } = renderPortal(`/p/${ORG_A}/expenses`);
    await user.click(await screen.findByRole('button', { name: 'Special features' }));
    const menu = await screen.findByRole('menu', { name: 'Special features' });
    expect(within(menu).getByRole('menuitem', { name: 'Groups' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Projects' })).not.toBeInTheDocument();
  });

});
