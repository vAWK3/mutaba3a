import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { HostedProfile, Schemas } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { resetUnassignedState } from '../../../data/unassignedQueries';
import { REVIEW_ID, reviewItem } from '../../__tests__/reviewFixtures';
import { answer, file, listOf, suggests } from './unassignedFixture';

/** MUT-2547: Unassigned, driven through the real router, and "I don't know this one" on Waiting for you. */
const ON = ['portal_nav', 'review_inbox'];
const PAGE = `/p/${ORG_A}/unassigned`;
const EMPTY = { items: [], nextCursor: null };
const studio = (over: Partial<HostedProfile> = {}) =>
  profile({ name: 'Rimal Studio', type: 'BUSINESS', business: true, owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...over });
const GULF = file(1, { filename: 'gulf.jpg', source: 'EMAIL', read: { ...file(1).read, phone: '04-6123456' }, ...suggests('SUPPLIER', 'v1', 'Gulf Feed', 'PHONE') });
const NOUR = file(2, { filename: 'nour.pdf', read: { ...file(2).read, party: 'N. Books Ltd' }, ...suggests('CUSTOMER', 'c1', 'Nour Books', 'TAX_NUMBER') });
const PHOTO = file(3, { filename: 'photo.jpg' });

beforeEach(() => {
  resetUnassignedState();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(body: Schemas['UnassignedList'] | Handler, { path = PAGE, features = ON, p = studio(), routes = {} }: { path?: string; features?: string[]; p?: HostedProfile; routes?: Record<string, Handler> } = {}) {
  const account = me([p]);
  account.user.features = features;
  const read: Handler = typeof body === 'function' ? body : () => ok(body);
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account),
    'GET /v1/unassigned': read,
    'GET /v1/unassigned/count': () => ok({ total: typeof body === 'function' ? 0 : body.total }),
    'GET /v1/waiting': () => ok({ status: 'ok', failed: [], total: 0, groups: [], generatedAt: '2026-12-24T08:00:00.000Z' }),
    'GET /v1/review': () => ok(EMPTY),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    'GET /v1/expenses': () => ok(EMPTY),
    'GET /v1/customers': () => ok(EMPTY),
    'GET /v1/vendors': () => ok({ items: [] }),
    ...routes,
  });
  const last = (key: string) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === key).at(-1);
  return { ...renderPortal(path), api: { ...api, last } };
}
const row = (name: string) => screen.findByRole('button', { name: new RegExp(name.replace('.', '\\.')) });
/** Another press that shows a toast sends what the showing one holds; so does leaving. Here the clock does it. */
const undoGone = () => vi.advanceTimersByTimeAsync(6100);

describe('who has it', () => {
  it('is not there without the sidebar: the address opens Home and nothing is read', async () => {
    const { api, router } = portal(listOf([GULF]), { features: ['review_inbox'] });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(api.count('GET /v1/unassigned')).toBe(0);
    expect(api.count('GET /v1/unassigned/count')).toBe(0);
  });
  it.each([
    ['a personal profile', studio({ type: 'PERSONAL', business: false })],
    ['a submitter', studio({ role: 'SUBMITTER', owned: false })],
  ])('is not for %s', async (_who, p) => {
    const { api, router } = portal(listOf([GULF]), { p });
    await waitFor(() => expect(locationOf(router)).not.toBe(PAGE));
    expect(api.count('GET /v1/unassigned')).toBe(0);
    expect(api.count('GET /v1/unassigned/count')).toBe(0);
  });
  it('lets someone who can only read see the files and what was read, with no action', async () => {
    const { user } = portal(listOf([GULF, NOUR]), { p: studio({ access: { payments: 'read', expenses: 'read', capture: 'none' } as HostedProfile['access'] }) });
    await user.click(await row('gulf.jpg'));
    expect(await screen.findByText('Same phone number as ⁨Gulf Feed⁩')).toBeInTheDocument();
    for (const name of ['Accept all suggestions', 'Assign to Gulf Feed', 'Delete', 'Choose a customer or supplier']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('the list', () => {
  it('shows where each came from, its day, what was read and whose it probably is, with the count in the sidebar', async () => {
    portal(listOf([GULF, NOUR, PHOTO]));
    const gulf = await row('gulf.jpg');
    expect(gulf).toHaveTextContent('Email · Dec 20, 2026');
    expect(gulf).toHaveTextContent(/Total .*2,400\.00.* · No name/);
    expect(gulf).toHaveTextContent('Gulf Feed');
    expect(await row('photo.jpg')).toHaveTextContent('No suggestion');
    expect(await screen.findByRole('link', { name: 'Unassigned, 3' })).toHaveAttribute('href', PAGE);
  });
  it('says when there are none', async () => {
    portal(listOf([]));
    expect(await screen.findByText('No unassigned files.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept all suggestions' })).toBeNull();
  });
  it('shows no claim while it loads, and offers Try again when it can’t be read', async () => {
    portal(never);
    expect(await screen.findByRole('heading', { name: 'Unassigned', level: 1 })).toBeInTheDocument();
    expect(screen.queryByText('No unassigned files.')).toBeNull();
  });
  it('offers Try again after a failure', async () => {
    let up = false;
    const { user } = portal(() => (up ? ok(listOf([])) : fail(500, 'INTERNAL')));
    const retry = await screen.findByRole('button', { name: /Try again/ });
    up = true;
    await user.click(retry);
    expect(await screen.findByText('No unassigned files.')).toBeInTheDocument();
  });
  it('filters by where it came from, in the address', async () => {
    const { user, router } = portal(listOf([GULF, PHOTO]));
    await user.selectOptions(await screen.findByLabelText('Came from'), 'EMAIL');
    await waitFor(() => expect(locationOf(router)).toBe(`${PAGE}?source=EMAIL`));
    expect(screen.queryByRole('button', { name: /photo\.jpg/ })).toBeNull();
  });
  it('reads right to left in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(listOf([]));
    expect(await screen.findByText('لا توجد ملفات غير مصنّفة.')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('one file', () => {
  it('says there is none, or that more than one fits', async () => {
    const { user } = portal(listOf([PHOTO, file(4, { filename: 'tie.jpg', none: 'TIE' })]));
    await user.click(await row('photo.jpg'));
    expect(await screen.findByText('No suggestion for this one.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(await row('tie.jpg'));
    expect(await screen.findByText('More than one fits.')).toBeInTheDocument();
  });

  it('nothing is applied until Assign is pressed, and it is sent when its Undo goes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let left = [GULF, NOUR];
      const { user, api } = portal(() => ok(listOf(left)), {
        routes: {
          'POST /v1/unassigned/assign': () => {
            left = [NOUR];
            return ok(answer([GULF.id]));
          },
        },
      });
      await user.click(await row('gulf.jpg'));
      const assign = await screen.findByRole('button', { name: 'Assign to Gulf Feed' });
      expect(api.count('POST /v1/unassigned/assign')).toBe(0);
      await user.click(assign);
      expect(await screen.findByText('1 assigned.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /gulf\.jpg/ })).toBeNull();
      expect(api.count('POST /v1/unassigned/assign')).toBe(0);
      await undoGone();
      await waitFor(() => expect(api.count('POST /v1/unassigned/assign')).toBe(1));
      expect(api.last('POST /v1/unassigned/assign')?.body).toEqual({ items: [{ id: GULF.id, version: 1, to: { kind: 'SUPPLIER', id: 'v1' } }] });
      expect(await row('nour.pdf')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Delete has Undo: the file is back and nothing was sent', async () => {
    const { user, api } = portal(listOf([PHOTO]));
    await user.click(await row('photo.jpg'));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted.')).toBeInTheDocument();
    expect(await screen.findByText('No unassigned files.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await row('photo.jpg')).toBeInTheDocument();
    expect(api.count('POST /v1/unassigned/delete')).toBe(0);
  });

  it('adds a new supplier from what was read, and asks for a name when there is none', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user, api } = portal(listOf([file(1, { filename: 'new.jpg', read: { ...file(1).read, taxNumber: '514123456', phone: '04-6123456' } })]), { routes: { 'POST /v1/unassigned/assign': () => ok(answer([file(1).id])) } });
      await user.click(await row('new.jpg'));
      await user.click(await screen.findByRole('button', { name: 'Add as a new supplier' }));
      expect(screen.getByLabelText('VAT file or company number')).toHaveValue('514123456');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Enter the name')).toBeInTheDocument();
      await user.type(screen.getByLabelText('Name'), 'Gulf Feed');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await undoGone();
      await waitFor(() => expect(api.last('POST /v1/unassigned/assign')?.body).toEqual({ items: [{ id: file(1).id, version: 1, to: { kind: 'SUPPLIER', name: 'Gulf Feed', taxNumber: '514123456', phone: '04-6123456' } }] }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('the picker lists the best matches first', async () => {
    const { user } = portal(listOf([file(1, { filename: 'pick.jpg', matches: [{ kind: 'SUPPLIER', id: 'z', name: 'Zed', reason: 'PHONE' }] })]), {
      routes: { 'GET /v1/vendors': () => ok({ items: [{ id: 'a', name: 'Abu Ali', matchedName: 'Abu Ali', exact: false }] }) },
    });
    await user.click(await row('pick.jpg'));
    await user.click(await screen.findByRole('button', { name: 'Choose a customer or supplier' }));
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByRole('button', { name: /Abu Ali/ });
    expect(within(drawer).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ZedSupplier', 'Abu AliSupplier']);
  });
});

describe('many files', () => {
  it('Accept all suggestions leaves the ones without, and says what failed and what went back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const MOVES = file(4, { filename: 'studio.jpg', ...suggests('BUSINESS', ORG_B, 'Studio B', 'FILED_THERE') });
      let left = [GULF, NOUR, PHOTO, MOVES];
      const { user, api } = portal(() => ok(listOf(left, [{ id: ORG_B, name: 'Studio B', takesInvoices: true }])), {
        routes: {
          'POST /v1/unassigned/assign': () => {
            left = [GULF, PHOTO];
            const [refused] = answer([GULF.id], { status: 'refused', reason: 'REFUSED', code: 'PERIOD_CLOSED' }).results;
            const [waits] = answer([NOUR.id], { status: 'waiting', missing: ['NUMBER'] }).results;
            return ok({ results: [refused, waits], done: 1 });
          },
          'POST /v1/unassigned/move': () => ok(answer([MOVES.id], { status: 'done' })),
        },
      });
      await user.click(await screen.findByRole('button', { name: 'Accept all suggestions' }));
      expect(await screen.findByText('3 assigned.')).toBeInTheDocument();
      expect(await row('photo.jpg')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /gulf\.jpg/ })).toBeNull();
      await undoGone();
      await waitFor(() => expect(api.last('POST /v1/unassigned/move')?.body).toEqual({ items: [{ id: MOVES.id, version: 1 }], profileId: ORG_B }));
      expect(await row('gulf.jpg')).toHaveTextContent('That month is closed');
      expect(await screen.findByText('Not done: 1')).toBeInTheDocument();
      expect(screen.getByText(/1 needs a look/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('assigns the chosen ones to one person', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user, api } = portal(listOf([GULF, NOUR, PHOTO]), { routes: { 'GET /v1/vendors': () => ok({ items: [{ id: 'a', name: 'Abu Ali', matchedName: 'Abu Ali', exact: false }] }), 'POST /v1/unassigned/assign': () => ok(answer([GULF.id, PHOTO.id])) } });
      await user.click(await screen.findByRole('checkbox', { name: 'Select gulf.jpg' }));
      await user.click(screen.getByRole('checkbox', { name: 'Select photo.jpg' }));
      expect(screen.getByText('2 selected')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Choose a customer or supplier' }));
      await user.click(await screen.findByRole('button', { name: /Abu Ali/ }));
      expect(await screen.findByText('2 assigned.')).toBeInTheDocument();
      await undoGone();
      const to = { kind: 'SUPPLIER', id: 'a' };
      await waitFor(() => expect(api.last('POST /v1/unassigned/assign')?.body).toEqual({ items: [{ id: GULF.id, version: 1, to }, { id: PHOTO.id, version: 1, to }] }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts everything back when nothing could be sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user } = portal(listOf([PHOTO]), { routes: { 'POST /v1/unassigned/delete': () => fail(500, 'INTERNAL') } });
      await user.click(await screen.findByRole('checkbox', { name: 'Select photo.jpg' }));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await undoGone();
      expect(await row('photo.jpg')).toBeInTheDocument();
      expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('"I don’t know this one" on Waiting for you', () => {
  const ITEM = reviewItem({ id: `receipt:${REVIEW_ID[1]}` });
  const path = `/p/${ORG_A}/waiting?filter=check&view=expenses&item=${encodeURIComponent(ITEM.id)}`;
  const waits = () => ok({ items: [ITEM], nextCursor: null });
  it('moves the file, and Undo brings it back at the version it has now', async () => {
    const { user, api } = portal(listOf([]), { path, routes: { 'GET /v1/review': waits, 'POST /v1/unassigned/mark': () => ok(answer([ITEM.id], { status: 'done', version: 7 })) } });
    await user.click(await screen.findByRole('button', { name: 'I don’t know this one' }));
    expect(await screen.findByText('Moved to Unassigned.')).toBeInTheDocument();
    expect(api.last('POST /v1/unassigned/mark')?.body).toEqual({ items: [{ id: ITEM.id, version: 1 }], unknown: true });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.last('POST /v1/unassigned/mark')?.body).toEqual({ items: [{ id: ITEM.id, version: 7 }], unknown: false }));
  });
  it('is not offered on a personal profile, which has no Unassigned', async () => {
    portal(listOf([]), { path, p: studio({ type: 'PERSONAL', business: false }), routes: { 'GET /v1/review': waits } });
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I don’t know this one' })).toBeNull();
  });
  it('is not offered without the sidebar', async () => {
    portal(listOf([]), { path: `/p/${ORG_A}/review?item=${encodeURIComponent(ITEM.id)}`, features: ['review_inbox'], routes: { 'GET /v1/review': waits } });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I don’t know this one' })).toBeNull();
  });
});
