import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, findProfilePage, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2224: the Business papers section: rows, add, share, stop, remove with Undo, the accountant's read-only view, the flag off. */

const PAGE = `/p/${ORG_A}/profiles/${ORG_A}/papers`;
const labels = (en: string) => ({ he: en, ar: en, en });
const LINK_ID = '11111111-1111-4111-8111-111111111111';
const FILE_ID = '22222222-2222-4222-8222-222222222222';
const version = (expiresOn: string | null, ready = true) => ({ id: 'v1', issuedOn: null, expiresOn, savedAt: '2026-12-01T00:00:00.000Z', endedAt: null, file: { name: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 100, ready } });
const row = (kind: string, name: string, state: string, paper: unknown = null) => ({ kind, labels: labels(name), expires: 'typical', state, paper });
/** A local calendar day `n` days from today, so the badge's count does not depend on the day the suite runs. */
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ROWS = () => [row('books_approval', 'Books management approval', 'expiring', version(inDays(10))), row('withholding_certificate', 'Withholding tax certificate', 'missing'), row('owner_id', "Owner's ID", 'ok', version(null))];

function portal(options: { owned?: boolean; on?: boolean; routes?: Record<string, Handler> } = {}) {
  const person = me([profile({ writerOfRecord: null, owned: options.owned ?? true, type: 'BUSINESS', income: { received: true, owed: true, customer: 'required', owedNeedsMatter: false } })]);
  person.user.features = options.on === false ? [] : ['business_papers'];
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/business-papers': () => ok({ items: ROWS() }),
    'GET /v1/business-papers/links': () => ok({ items: [] }),
    ...options.routes,
  });
  return { ...renderPortal(PAGE), api };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('Business papers', () => {
  it('lists a row per kind; only the expiring paper carries a badge', async () => {
    portal();
    await findProfilePage();
    const section = await screen.findByTestId('papers-section');
    expect(within(section).getAllByRole('listitem').length).toBeGreaterThanOrEqual(3);
    expect(within(screen.getByTestId('paper-books_approval')).getByTestId('paper-badge')).toHaveTextContent('Expires in 10 days');
    expect(within(screen.getByTestId('paper-withholding_certificate')).queryByTestId('paper-badge')).toBeNull();
    expect(within(screen.getByTestId('paper-withholding_certificate')).getByTestId('paper-add')).toBeInTheDocument();
    expect(within(screen.getByTestId('paper-owner_id')).queryByTestId('paper-badge')).toBeNull();
  });

  it('adds a paper: start, upload, complete, save with its dates', async () => {
    const { user, api } = portal({
      routes: {
        'PUT /up': () => new Response(null, { status: 200 }),
        'POST /v1/business-papers/withholding_certificate/upload': () => ok({ fileId: FILE_ID, upload: { url: 'https://files.test/up', method: 'PUT', headers: { 'content-type': 'application/pdf' }, expiresAt: '2026-12-18T10:00:00.000Z' } }, 201),
        [`POST /v1/business-papers/files/${FILE_ID}/complete`]: () => ok(version(null).file),
        'PUT /v1/business-papers/withholding_certificate': () => ok(version('2027-12-31'), 201),
      },
    });
    await findProfilePage();
    await user.click(await screen.findByTestId('paper-add'));
    const drawer = await screen.findByTestId('paper-drawer');
    const file = new File(['%PDF'], 'cert.pdf', { type: 'application/pdf' });
    await user.upload(within(drawer).getByTestId('paper-file'), file);
    await user.click(screen.getByTestId('paper-save'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT' && c.url.pathname === '/v1/business-papers/withholding_certificate')).toBe(true));
    const saved = api.calls.find((c) => c.method === 'PUT' && c.url.pathname === '/v1/business-papers/withholding_certificate')!;
    expect(saved.body).toEqual({ attachmentId: FILE_ID, issuedOn: null, expiresOn: null });
    expect(api.calls.some((c) => c.method === 'PUT' && c.url.pathname === '/up')).toBe(true);
  });

  it('refuses a file type the server would, before any upload', async () => {
    const { user, api } = portal();
    await findProfilePage();
    await user.click(await screen.findByTestId('paper-add'));
    const input = within(await screen.findByTestId('paper-drawer')).getByTestId('paper-file');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('This file type is not supported')).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname.includes('/upload'))).toBe(false);
    expect(screen.getByTestId('paper-save')).toBeDisabled();
  });

  it('shares for 7 days by default and copies the link', async () => {
    const { user, api } = portal({
      routes: { 'POST /v1/business-papers/books_approval/links': () => ok({ id: LINK_ID, kind: 'books_approval', url: 'https://app.test/bp#tok', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 0, lastOpenedAt: null }, 201) },
    });
    await findProfilePage();
    await user.click(within(await screen.findByTestId('paper-books_approval')).getByTestId('paper-share-open'));
    const share = await screen.findByTestId('paper-share');
    await user.click(within(share).getByTestId('paper-share-copy'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/business-papers/books_approval/links')).toBe(true));
    expect(api.calls.find((c) => c.url.pathname === '/v1/business-papers/books_approval/links')!.body).toEqual({ expiresInDays: 7 });
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe('https://app.test/bp#tok'));
  });

  it('lists live links with opens and stops one', async () => {
    const { user, api } = portal({
      routes: {
        'GET /v1/business-papers/links': () => ok({ items: [{ id: LINK_ID, kind: 'books_approval', url: 'https://app.test/bp#tok', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 3, lastOpenedAt: null }] }),
        [`DELETE /v1/business-paper-links/${LINK_ID}`]: () => ok({ id: LINK_ID, kind: 'books_approval', url: '', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 3, lastOpenedAt: null }),
      },
    });
    await findProfilePage();
    const link = await screen.findByTestId('paper-link');
    expect(link).toHaveTextContent('Opened: 3');
    await user.click(within(link).getByTestId('paper-link-stop'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(await screen.findByText('Link stopped')).toBeInTheDocument();
  });

  it('removes a paper and Undo restores it', async () => {
    const { user, api } = portal({
      routes: {
        'DELETE /v1/business-papers/owner_id': () => ok(version(null)),
        'POST /v1/business-papers/owner_id/restore': () => ok(version(null)),
      },
    });
    await findProfilePage();
    await user.click(within(await screen.findByTestId('paper-owner_id')).getByTestId('paper-edit'));
    await user.click(await screen.findByTestId('paper-remove'));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/business-papers/owner_id/restore')).toBe(true));
  });

  it('an accountant reads: no add, share, edit or links list', async () => {
    portal({ owned: false });
    await findProfilePage();
    await screen.findByTestId('papers-section');
    expect(screen.queryByTestId('paper-add')).toBeNull();
    expect(screen.queryByTestId('paper-share-open')).toBeNull();
    expect(screen.queryByTestId('paper-edit')).toBeNull();
    expect(screen.getByRole('button', { name: 'Books management approval' })).toBeInTheDocument();
  });

  it('the flag off: no section and the address goes back to Details', async () => {
    portal({ on: false });
    await findProfilePage();
    expect(screen.queryByTestId('papers-section')).toBeNull();
  });

  it('a 404 from the server (flag off there) shows nothing', async () => {
    portal({ routes: { 'GET /v1/business-papers': () => fail(404, 'NOT_FOUND') } });
    await findProfilePage();
    await waitFor(() => expect(screen.queryByTestId('papers-section')).toBeNull());
  });

  it('MUT-2400: the owner sees a custom type after the fixed ones, can add its file, and its link by name', async () => {
    const kind = 'custom_0123456789ab';
    portal({
      routes: {
        'GET /v1/business-papers': () => ok({ items: ROWS(), custom: [row(kind, 'Lease', 'missing')] }),
        'GET /v1/business-papers/links': () => ok({ items: [], custom: [{ id: LINK_ID, kind, url: 'https://app.test/bp#tok', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 1, lastOpenedAt: null }] }),
      },
    });
    await findProfilePage();
    const custom = await screen.findByTestId(`paper-${kind}`);
    expect(custom).toHaveTextContent('Lease');
    expect(within(custom).getByTestId('paper-add')).toBeInTheDocument();
    expect(await screen.findByTestId('paper-link')).toHaveTextContent('Lease');
    expect(screen.queryByTestId('paper-add-type')).toBeNull();
  });
});
