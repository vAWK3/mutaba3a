import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../../api/client';
import { fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-2271 (epic MUT-2250): Operator › Reviews. The items by status, an item's record in a drawer with Record meeting
 * answer and New version, New review with its checks, and the reviewers with their consented name.
 */
const REVIEWER = '7a1d5c3e-2b4f-4e6a-9c8d-0f1e2d3c4b5a';
const Q = '0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e21';
const C = '0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e22';
const V1 = '1b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e31';
/** A step-up window still open: writes go straight through. */
const STEPPED_UP = '2099-01-01T00:00:00.000Z';
const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};
const row = (id: string, over: Record<string, unknown>) => ({ id, kind: 'question', contentKind: null, title: { en: id }, status: 'open', versionN: 1, waitingSince: '2026-12-22T08:00:00.000Z', ticketKey: 'MUT-2247', reviewerUserId: REVIEWER, ...over });
const detail = (id: string, over: Record<string, unknown>) => ({
  ...row(id, {}),
  contextUrl: null,
  options: [],
  versions: [{ id: V1, n: 1, body: { en: 'Text one' }, whatChanged: null, files: [], contentHash: 'a'.repeat(64), sentAt: '2026-12-22T06:00:00.000Z' }],
  decisions: [],
  notes: [],
  createdVia: 'operator',
  closedAt: null,
  ...over,
});
const question = detail(Q, { title: { en: 'Refundable deposit' }, options: [{ key: 'o1', label: { en: 'When applied' } }, { key: 'o2', label: { en: 'When received' } }] });
const page = detail(C, { kind: 'content', contentKind: 'help_page', title: { en: 'Allocation number' }, status: 'changes_asked', decisions: [{ id: '2b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e41', versionId: V1, versionN: 1, outcome: 'changes_asked', source: 'reviewer', optionKey: null, text: 'Name the form', saidOn: null, reviewer: null, at: '2026-12-22T08:30:00.000Z', withdrawn: false }] });

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/reviews': (r) => ok({ items: [row(Q, { title: question.title }), row(C, { kind: 'content', contentKind: 'help_page', title: page.title, status: 'changes_asked' })].filter((x) => !r.url.searchParams.get('status') || x.status === r.url.searchParams.get('status')), nextCursor: null }),
    [`GET /v1/operator/reviews/${Q}`]: () => ok(question),
    [`GET /v1/operator/reviews/${C}`]: () => ok(page),
    'GET /v1/operator/reviewers': () => ok({ reviewers: [{ userId: REVIEWER, name: 'Samer Khoury', email: 'samer@khoury-cpa.com', reviewerAt: '2026-12-18T10:00:00.000Z', profile: { names: { en: 'Samer Khoury' }, titles: { en: 'CPA' }, consentedAt: '2026-12-20T08:00:00.000Z' }, open: 1 }], stepUpUntil: STEPPED_UP }),
    'POST /v1/operator/reviews': (r) => ok(detail('0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e29', { kind: r.body.kind, title: r.body.title }), 201),
    [`POST /v1/operator/reviews/${Q}/meeting-answer`]: () => ok({ ...question, status: 'to_confirm' }, 201),
    [`POST /v1/operator/reviews/${C}/versions`]: () => ok({ ...page, status: 'open' }, 201),
    ...routes,
  });
  return { api, ...renderPortal(path) };
}

beforeEach(() => {
  vi.stubGlobal('__TERMS_URL__', 'https://site.example/terms');
  localStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('Operator › Reviews (MUT-2271)', () => {
  it('has a tab with the Changes asked count, the items with status, ticket, reviewer and age, and the reviewers', async () => {
    portal('/operator/reviews');
    expect(await screen.findByRole('link', { name: 'Reviews (1)' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Reviews' });
    expect(await within(list).findByText('Refundable deposit')).toBeInTheDocument();
    await waitFor(() => expect(list).toHaveTextContent('Changes asked · MUT-2247 · Samer Khoury'));
    expect(screen.getByText(/Samer Khoury, CPA · Name shown since/)).toBeInTheDocument();
  });

  it('records a meeting answer on an open question and sends it to confirm', async () => {
    const { api, user } = portal(`/operator/reviews?item=${Q}`);
    await user.click(await screen.findByRole('button', { name: 'Record meeting answer' }));
    await user.click(screen.getByRole('radio', { name: 'When applied' }));
    await user.type(screen.getByLabelText('Answer'), 'On the invoice');
    await user.click(screen.getByRole('button', { name: 'Send to confirm' }));
    await screen.findByText('Sent to the reviewer');
    const sent = api.calls.find((c) => c.url.pathname.endsWith('/meeting-answer'))!;
    expect(sent.body).toMatchObject({ versionId: V1, optionKey: 'o1', text: 'On the invoice' });
    expect(sent.body.saidOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a write the server refuses for the step-up stays undone and asks to confirm with the passkey', async () => {
    const { api, user } = portal(`/operator/reviews?item=${Q}`, {
      [`POST /v1/operator/reviews/${Q}/close`]: () => fail(403, 'RECENT_SIGN_IN_REQUIRED', { method: 'passkey', windowMinutes: 10 }),
    });
    await screen.findByRole('button', { name: 'Record meeting answer' });
    await user.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(await screen.findByRole('button', { name: 'Confirm with passkey' })).toBeInTheDocument();
    expect(api.calls.filter((c) => c.url.pathname.endsWith('/close'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Record meeting answer' })).toBeInTheDocument();
  });

  it('shows the reviewer’s note and sends a new version with what changed', async () => {
    const { api, user } = portal(`/operator/reviews?item=${C}`);
    expect(await screen.findByText('Name the form')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New version' }));
    await user.type(screen.getByLabelText('What changed'), 'Named the form');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Sent to the reviewer');
    expect(api.calls.find((c) => c.url.pathname.endsWith('/versions'))!.body).toEqual({ body: { en: 'Text one' }, whatChanged: { en: 'Named the form' } });
  });

  it('files a question: a title is required, links only to our website, and the event carries the kind', async () => {
    const { api, user } = portal('/operator/reviews?newReview=1');
    const send = await screen.findByRole('button', { name: 'Send' });
    await user.click(send);
    expect(await screen.findByText('Add a title')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Title'), 'Returned cheque');
    await user.type(screen.getByLabelText('Page link'), 'https://example.com/x');
    expect(screen.getByText('Only site.example links')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Page link'));
    await user.click(screen.getByRole('button', { name: 'Add option' }));
    await user.type(screen.getByLabelText('1'), 'Yes');
    await user.click(send);
    expect(await screen.findByText('2 to 6 options')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add option' }));
    await user.type(screen.getByLabelText('2'), 'No');
    await user.click(send);
    await screen.findByText('Sent to the reviewer');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/operator/reviews')!.body).toMatchObject({
      kind: 'question',
      title: { en: 'Returned cheque' },
      options: [
        { key: 'o1', label: { en: 'Yes' } },
        { key: 'o2', label: { en: 'No' } },
      ],
      contextUrl: null,
      reviewerUserId: REVIEWER,
    });
    expect(trackPortal).toHaveBeenCalledWith('operator_review_created', { kind: 'question' });
  });

  it('points at the field the server found client details in', async () => {
    const { user } = portal('/operator/reviews?newReview=1', { 'POST /v1/operator/reviews': () => fail(409, 'REVIEW_PERSONAL_DATA', { reason: 'REVIEW_PERSONAL_DATA', field: 'title.en', kind: 'phone' }) });
    await user.type(await screen.findByLabelText('Title'), 'Call 050-1234567');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Remove client details')).toBeInTheDocument();
  });
});
