import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { StatementListItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-1496 (epic MUT-1493, ADR-510): the statements archive: table and grid, thumbnails, preview drawer, Open file, Delete. */

const BASE = `/p/${ORG_A}/expenses/statements`;
const CONFIRMED = 'a0000000-0000-4000-8000-000000000001';
const REVIEW = 'a0000000-0000-4000-8000-000000000002';
const READING = 'a0000000-0000-4000-8000-000000000003';
const FAILED = 'a0000000-0000-4000-8000-000000000004';
const NOFILE = 'a0000000-0000-4000-8000-000000000005';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function item(id: string, over: Partial<StatementListItem> = {}): StatementListItem {
  return {
    id,
    status: 'CONFIRMED',
    failReason: null,
    pagesTotal: 2,
    pagesDone: 2,
    kind: 'card',
    accountTail: '4821',
    statementDate: '2026-12-02',
    rows: 0,
    paymentAccountId: null,
    expiresAt: null,
    createdAt: '2026-12-03T10:00:00Z',
    periodFrom: '2026-11-03',
    periodTo: '2026-12-01',
    total: '-421530',
    currency: 'ILS',
    hasFile: true,
    ...over,
  };
}

const ITEMS: StatementListItem[] = [
  item(CONFIRMED),
  item(REVIEW, { status: 'REVIEW', rows: 7, expiresAt: '2026-12-18T00:00:00Z', statementDate: '2026-12-09' }),
  item(READING, { status: 'PENDING', pagesDone: 1, kind: 'bank', accountTail: '0377', periodFrom: null, periodTo: null, total: null, currency: null }),
  item(FAILED, { status: 'FAILED', kind: 'unknown', accountTail: null, periodFrom: null, periodTo: null, total: null, currency: null }),
  item(NOFILE, { kind: 'bank', accountTail: '9912', hasFile: false, total: '184000', currency: 'USD' }),
];

function portal(world: { items?: StatementListItem[]; expenses?: 'read-write' | 'read'; routes?: Record<string, Handler> } = {}) {
  let items = world.items ?? ITEMS;
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(me([profile({ writerOfRecord: null, owned: true, access: { payments: 'read-write', expenses: world.expenses ?? 'read-write', capture: 'read-write' } })])),
    ...emptyProfileRoutes(),
    'GET /v1/bank-statements/reads': () => ok({ items }),
    ...world.routes,
  };
  const api = stubApi(routes);
  return { ...renderPortal(`${BASE}`), api, remove: (id: string) => (items = items.filter((i) => i.id !== id)) };
}

const thumbRoutes = (): Record<string, Handler> => ({
  [`GET /v1/bank-statements/reads/${CONFIRMED}/thumbnail`]: () => ok({ url: 'https://files.test/thumb-confirmed.webp', expiresAt: '2099-01-01T00:00:00Z', mimeType: 'image/webp' }),
  [`GET /v1/bank-statements/reads/${REVIEW}/thumbnail`]: () => fail(404, 'NOT_FOUND', { reason: 'THUMBNAIL_UNAVAILABLE' }),
});

describe('the statements table', () => {
  it('has Issued, Period, Account and Total, and no Status column', async () => {
    portal({ routes: thumbRoutes() });
    const table = await screen.findByRole('table', { name: 'Statements' });
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers.slice(0, 4)).toEqual(['Issued', 'Period', 'Account', 'Total']);
    expect(headers).not.toContain('Status');
  });

  it('shows a mark only for a statement that is reading, failed or has rows to review, and none when confirmed', async () => {
    portal({ routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    expect(screen.getByText('7 rows to review')).toBeTruthy();
    expect(screen.getByText(/1 of 2 pages/)).toBeTruthy();
    expect(screen.getByText("Couldn't read")).toBeTruthy();
    expect(screen.queryByText('Confirmed')).toBeNull();
    const confirmedRow = screen.getAllByText('Card ••4821')[0]!.closest('tr')!;
    expect(within(confirmedRow).queryByText(/review|Reading|read/i)).toBeNull();
  });

  it('shows the period and the total in the statement’s own currency, and a dash when there is none', async () => {
    portal({ routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    const rows = screen.getAllByRole('row');
    const confirmed = rows.find((r) => within(r).queryByText('Card ••4821') && within(r).queryByText(/4,215\.30/))!;
    expect(within(confirmed).getByText(/4,215\.30/)).toBeTruthy();
    expect(within(confirmed).getByText(/Nov 3, 2026/)).toBeTruthy();
    const usd = rows.find((r) => within(r).queryByText('Account ••9912'))!;
    expect(within(usd).getByText(/1,840\.00/)).toBeTruthy();
    const reading = rows.find((r) => within(r).queryByText('Account ••0377'))!;
    expect(within(reading).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('shows the first page where the server draws one, and a plain tile where it cannot or there is no file', async () => {
    const { api } = portal({ routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    await waitFor(() => expect(document.querySelector('img[src="https://files.test/thumb-confirmed.webp"]')).toBeTruthy());
    expect(api.count(`GET /v1/bank-statements/reads/${NOFILE}/thumbnail`)).toBe(0);
    expect(api.count(`GET /v1/bank-statements/reads/${REVIEW}/thumbnail`)).toBeGreaterThan(0);
    expect(document.querySelectorAll('img').length).toBe(1);
  });
});

describe('Open file and Delete', () => {
  it('Open file asks for a signed link and sends the new tab to it; a statement with no file has none', async () => {
    const tab = { opener: 'x', location: { href: '' }, close: vi.fn() };
    vi.stubGlobal('open', vi.fn(() => tab));
    const { api, user } = portal({
      routes: { ...thumbRoutes(), [`GET /v1/bank-statements/reads/${CONFIRMED}/file`]: () => ok({ url: 'https://files.test/statement.pdf', expiresAt: '2099-01-01T00:00:00Z', mimeType: 'application/pdf' }) },
    });
    await screen.findByRole('table', { name: 'Statements' });
    const noFileRow = screen.getByText('Account ••9912').closest('tr')!;
    expect(within(noFileRow).queryByRole('button', { name: 'Open file' })).toBeNull();
    const row = screen.getAllByText('Card ••4821')[0]!.closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Open file' }));
    await waitFor(() => expect(tab.location.href).toBe('https://files.test/statement.pdf'));
    expect(tab.opener).toBeNull();
    expect(api.count(`GET /v1/bank-statements/reads/${CONFIRMED}/file`)).toBe(1);
  });

  it('Delete asks first in the row, then removes the statement and its row, and Cancel changes nothing', async () => {
    const { api, user, remove } = portal({
      routes: {
        ...thumbRoutes(),
        [`DELETE /v1/bank-statements/reads/${CONFIRMED}`]: () => ok(undefined, 204),
      },
    });
    await screen.findByRole('table', { name: 'Statements' });
    const row = () => screen.getAllByText('Card ••4821')[0]!.closest('tr')!;
    await user.click(within(row()).getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Delete this statement and its file? The entries made from it stay.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.count(`DELETE /v1/bank-statements/reads/${CONFIRMED}`)).toBe(0);
    await user.click(within(row()).getByRole('button', { name: 'Delete' }));
    remove(CONFIRMED);
    await user.click(within(screen.getByRole('group')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.count(`DELETE /v1/bank-statements/reads/${CONFIRMED}`)).toBe(1));
    await waitFor(() => expect(screen.queryByText('Delete this statement and its file? The entries made from it stay.')).toBeNull());
  });

  it('a read-only role sees Open file but no Delete', async () => {
    portal({ expenses: 'read', routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    expect(screen.getAllByRole('button', { name: 'Open file' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});

describe('the grid and the preview drawer', () => {
  it('switching to Grid shows a card per statement, keeps it on this device, and Table brings the table back', async () => {
    const { user, unmount } = portal({ routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    await user.click(screen.getByRole('radio', { name: 'Grid' }));
    const list = await screen.findByRole('list', { name: 'Statements' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(ITEMS.length);
    expect(screen.queryByRole('table')).toBeNull();
    expect(localStorage.getItem('mtb3a.statements.view')).toBe('grid');
    unmount();
    const again = portal({ routes: thumbRoutes() });
    expect(await screen.findByRole('list', { name: 'Statements' })).toBeTruthy();
    await again.user.click(screen.getByRole('radio', { name: 'Table' }));
    expect(await screen.findByRole('table', { name: 'Statements' })).toBeTruthy();
  });

  it('the thumbnail opens a drawer with the facts, Open statement, Open file and Delete', async () => {
    const { user } = portal({ routes: thumbRoutes() });
    await screen.findByRole('table', { name: 'Statements' });
    const row = screen.getAllByText('Card ••4821')[0]!.closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Preview' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Open statement' }).getAttribute('href')).toBe(`${BASE}/${CONFIRMED}`);
    expect(within(drawer).getByRole('button', { name: 'Open file' })).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(within(drawer).getByText(/4,215\.30/)).toBeTruthy();
  });
});
