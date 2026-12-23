import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';

/** The list answers without what only the item's own page reads. */
const DETAIL_ONLY = ['contextUrl', 'options', 'versions', 'decisions', 'notes'];
const listRow = (item: object) => Object.fromEntries(Object.entries(item).filter(([key]) => !DETAIL_ONLY.includes(key)));

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-2270 (epic MUT-2250, layout B): the reviewer's Reviews. Open is grouped To confirm · To answer · To approve; the
 * pane answers, confirms, approves (the name step on the first approval) or asks for changes, with Undo; a stale version
 * reloads the item; anyone who isn't a reviewer never reaches the page.
 */
const Q = '0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e21';
const C = '0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e22';
const M = '0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e23';
const V = (n: number) => `1b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e3${n}`;
const D = '2b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e41';

const summary = (id: string, over: Record<string, unknown>) => ({ id, kind: 'question', contentKind: null, title: { en: id }, status: 'open', versionN: 1, waitingSince: '2026-12-22T08:00:00.000Z', ...over });
const version = (n: number, body: string, over: Record<string, unknown> = {}) => ({ id: V(n), n, body: { en: body }, whatChanged: null, files: [], contentHash: 'a'.repeat(64), sentAt: '2026-12-22T06:00:00.000Z', ...over });

const question = {
  ...summary(Q, { title: { en: 'Refundable deposit' }, waitingSince: '2026-12-22T09:00:00.000Z' }),
  contextUrl: null,
  options: [
    { key: 'applied', label: { en: 'Income when applied' } },
    { key: 'received', label: { en: 'Income when received' } },
  ],
  versions: [version(1, 'Is the receipt a tax document?')],
  decisions: [],
  notes: [],
};
const content = {
  ...summary(C, { kind: 'content', contentKind: 'help_page', title: { en: 'Allocation number' }, versionN: 2 }),
  contextUrl: 'https://site.example/en/help/allocation-number',
  options: [],
  versions: [version(1, 'Old text'), version(2, 'New text', { id: V(2), whatChanged: { en: 'The threshold' } })],
  decisions: [{ id: D, versionId: V(1), versionN: 1, outcome: 'changes_asked', source: 'reviewer', optionKey: null, text: 'Say the threshold', saidOn: null, reviewer: null, at: '2026-12-19T08:00:00.000Z', withdrawn: false }],
  notes: [],
};
const meeting = {
  ...summary(M, { title: { en: 'Returned cheque' }, status: 'to_confirm', waitingSince: '2026-12-21T18:00:00.000Z' }),
  contextUrl: null,
  options: [],
  versions: [version(1, 'Does the income reverse?')],
  decisions: [{ id: D, versionId: V(1), versionN: 1, outcome: 'answered', source: 'meeting', optionKey: null, text: 'Yes, on the return date', saidOn: '2026-12-21', reviewer: null, at: '2026-12-21T18:00:00.000Z', withdrawn: false }],
  notes: [],
};

function portal(path: string, opts: { reviewer?: boolean; routes?: Record<string, Handler>; consented?: boolean } = {}) {
  const { reviewer = true, routes = {}, consented = true } = opts;
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const items = { [Q]: question, [C]: content, [M]: meeting } as Record<string, typeof question>;
  const decided = (r: StubRequest, id: string) => {
    const it = items[id]!;
    return ok({ ...it, status: r.body.outcome === 'approved' ? 'approved' : 'answered', decisions: [...it.decisions, { id: '3b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e51', versionId: r.body.versionId, versionN: 1, outcome: r.body.outcome, source: 'reviewer', optionKey: r.body.optionKey ?? null, text: r.body.text ?? null, saidOn: null, reviewer: null, at: '2026-12-22T08:01:00.000Z', withdrawn: false }] });
  };
  const api = stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features: ['review_desk'] }, clients: [], ...(reviewer ? { reviewer: { open: 3 } } : {}) }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [] }),
    'GET /v1/reviews': (r) => ok({ items: r.url.searchParams.get('status') === 'done' ? [] : [question, content, meeting].map(listRow), nextCursor: null }),
    [`GET /v1/reviews/${Q}`]: () => ok(question),
    [`GET /v1/reviews/${C}`]: () => ok(content),
    [`GET /v1/reviews/${M}`]: () => ok(meeting),
    [`POST /v1/reviews/${Q}/seen`]: () => new Response(null, { status: 204 }),
    [`POST /v1/reviews/${C}/seen`]: () => new Response(null, { status: 204 }),
    [`POST /v1/reviews/${M}/seen`]: () => new Response(null, { status: 204 }),
    [`POST /v1/reviews/${Q}/decisions`]: (r) => decided(r, Q),
    [`POST /v1/reviews/${C}/decisions`]: (r) => decided(r, C),
    [`POST /v1/reviews/${M}/decisions`]: (r) => decided(r, M),
    'GET /v1/reviews/me/profile': () => ok({ names: consented ? { en: 'Samer Khoury' } : {}, titles: {}, consentedAt: consented ? '2026-12-20T08:00:00.000Z' : null }),
    'PUT /v1/reviews/me/profile': (r) => ok({ ...r.body, consentedAt: '2026-12-22T08:00:00.000Z' }),
    ...routes,
  });
  return { api, ...renderPortal(path) };
}

const events = () => trackPortal.mock.calls.map(([name, props]) => [name, props]);

beforeEach(() => {
  localStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Reviews (MUT-2270)', () => {
  it('groups Open as To confirm, To answer, To approve and opens the first one; the pill has Reviews', async () => {
    portal('/client-books/reviews?via=email');
    const list = await screen.findByRole('complementary', { name: 'Reviews' });
    await within(list).findByText('Returned cheque');
    expect(within(list).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['To confirm 1', 'To answer 1', 'To approve 1']);
    expect(await screen.findByText('Yes, on the return date')).toBeInTheDocument();
    expect(screen.getByTestId('desk-pill-reviews')).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(events()).toContainEqual(['review_list_opened', { via: 'email' }]));
    expect(events()).toContainEqual(['review_desk_item_opened', { kind: 'question', state: 'to_confirm' }]);
  });

  it('answers a question with an option, offers Undo, and moves to the next open item', async () => {
    const { api, router, user } = portal(`/client-books/reviews?item=${Q}`);
    await user.click(await screen.findByRole('radio', { name: 'Income when applied' }));
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    await screen.findByText('Answer sent');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/decisions'))!;
    expect(sent.body).toEqual({ versionId: V(1), outcome: 'answered', optionKey: 'applied', text: null });
    expect(sent.headers.get('Idempotency-Key')).toBeTruthy();
    expect(events()).toContainEqual(['review_answered', { via: 'options' }]);
    await waitFor(() => expect(locationOf(router)).toContain(`item=${C}`));
  });

  it('keeps Send answer off until there is a pick or text, and Other asks for the answer', async () => {
    const { user } = portal(`/client-books/reviews?item=${Q}`);
    const send = await screen.findByRole('button', { name: 'Send answer' });
    expect(send).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Other' }));
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('Your answer'), 'Depends on the contract');
    expect(send).toBeEnabled();
  });

  it('confirms a meeting answer, and Correct opens the box with the recorded text', async () => {
    const { api, user } = portal(`/client-books/reviews?item=${M}`);
    await user.click(await screen.findByRole('button', { name: 'Correct' }));
    expect(screen.getByLabelText('Your answer')).toHaveValue('Yes, on the return date');
    await user.clear(screen.getByLabelText('Your answer'));
    await user.type(screen.getByLabelText('Your answer'), 'Yes, on the day the bank returned it');
    await user.click(screen.getByRole('button', { name: 'Send correction' }));
    await screen.findByText('Confirmed');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/decisions'))!.body).toMatchObject({ outcome: 'corrected', text: 'Yes, on the day the bank returned it' });
    expect(events()).toContainEqual(['review_confirmed', { corrected: true }]);
  });

  it('shows what changed in version 2 and his note on version 1, and approves version 2', async () => {
    const { api, user } = portal(`/client-books/reviews?item=${C}`);
    expect(await screen.findByText('The threshold')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the page/ })).toHaveAttribute('href', 'https://site.example/en/help/allocation-number');
    await user.click(screen.getByRole('button', { name: 'Show version 1' }));
    expect(screen.getByText('Say the threshold')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve version 2' }));
    await screen.findByText('Approved');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/decisions'))!.body).toEqual({ versionId: V(2), outcome: 'approved' });
    expect(events()).toContainEqual(['review_approved', { version: 2, first: false }]);
  });

  it('asks for the name and professional title on the first approval, with the byline as it will read', async () => {
    const { api, user } = portal(`/client-books/reviews?item=${C}`, { consented: false });
    await user.click(await screen.findByRole('button', { name: 'Approve version 2' }));
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Samer Khoury');
    await user.type(screen.getByLabelText('Professional title'), 'CPA');
    expect(screen.getByText(/^Reviewed by Samer Khoury, CPA, /)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve and show this name' }));
    await screen.findByText('Approved');
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({ names: { en: 'Samer Khoury' }, titles: { en: 'CPA' } });
    expect(events()).toContainEqual(['review_approved', { version: 2, first: true }]);
  });

  it('asks for changes with a required note', async () => {
    const { api, user } = portal(`/client-books/reviews?item=${C}`);
    await user.click(await screen.findByRole('button', { name: 'Ask for changes' }));
    const form = screen.getByLabelText('What should change?').closest('form')!;
    const send = within(form).getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('What should change?'), 'Name the form');
    await user.click(send);
    await screen.findByText('Sent');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/decisions'))!.body).toEqual({ versionId: V(2), outcome: 'changes_asked', text: 'Name the form' });
    expect(events()).toContainEqual(['review_changes_asked', { version: 2 }]);
  });

  it('reloads the item when the version went stale, and says a newer one arrived', async () => {
    let reads = 0;
    const v3 = { ...content, versionN: 3, versions: [...content.versions, version(3, 'Third text', { id: V(3), whatChanged: { en: 'Again' } })] };
    const { user } = portal(`/client-books/reviews?item=${C}`, {
      routes: {
        [`GET /v1/reviews/${C}`]: () => ok(reads++ === 0 ? content : v3),
        [`POST /v1/reviews/${C}/decisions`]: () => fail(409, 'REVIEW_VERSION_STALE'),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Approve version 2' }));
    expect(await screen.findByText('New version 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve version 2' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByRole('button', { name: 'Approve version 3' })).toBeInTheDocument();
  });

  it('keeps the draft on this device when the send fails offline', async () => {
    const { user } = portal(`/client-books/reviews?item=${Q}`, { routes: { [`POST /v1/reviews/${Q}/decisions`]: () => Promise.reject(new TypeError('Failed to fetch')) } });
    await user.click(await screen.findByRole('radio', { name: 'Other' }));
    await user.type(screen.getByLabelText('Your answer'), 'Kept');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByText("You're offline. Your answer is saved.")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(`mtb3a.reviewDraft.${Q}`)!)).toEqual({ optionKey: null, other: true, text: 'Kept' });
  });

  it('sends anyone who is not a reviewer away, with no pill entry', async () => {
    const { router } = portal('/client-books/reviews', { reviewer: false });
    await waitFor(() => expect(locationOf(router)).not.toContain('/client-books/reviews'));
    expect(screen.queryByTestId('desk-pill-reviews')).toBeNull();
  });
});
