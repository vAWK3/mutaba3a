import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { DocumentsDue, DueItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CUSTOMERS, C1, page } from './fixtures';

/**
 * MUT-864 (Basel's pick C, 2026-12-15): Issue all's held items walk one by one in a side panel; the list only marks them,
 * and a Held · N chip on the group reopens the panel. The owner's choices are the issue drawer's (ADR-560).
 */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
const ME = ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing'] } }))(me([OWN]));
const TO_ISSUE = `/p/${ORG_A}/documents/to-issue`;

const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';
const E3 = 'e0000000-0000-4000-8000-000000000003';

const item = (id: string, over: Partial<DueItem> = {}): DueItem => ({
  kind: 'TAX_INVOICE',
  entry: { kind: 'owed', id, number: `CHG-2026-${id.slice(-4)}` },
  customerId: C1,
  amount: '3400.00',
  currency: 'ILS',
  date: '2026-11-19',
  issuable: true,
  action: 'ISSUE',
  reason: null,
  appliesToDocumentId: null,
  shareOf: null,
  hold: null,
  ...over,
});

const due = (items: DueItem[]): DocumentsDue => ({ view: 'to-issue', groups: [{ customerId: C1, items }], counts: { total: items.length, byKind: { TAX_INVOICE: items.length } } });
const HELD = item(E1, { hold: { heldKey: 'key-1', status: 'HELD' } });
const APPROVED = item(E2, { hold: { heldKey: 'key-2', status: 'CONTINUE_APPROVED' }, amount: '1200.00' });
const PLAIN = item(E3, { amount: '700.00' });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

function portal(groups: DocumentsDue, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(ME),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [] }),
    'GET /v1/documents-due': () => ok(groups),
    'GET /v1/documents-due/count': () => ok({ total: groups.counts.total }),
    ...routes,
  });
  return { ...renderPortal(TO_ISSUE), api, user: userEvent.setup() };
}

describe('Issue all: held items in a side panel (MUT-864, option C)', () => {
  it('marks a held row with Held, adds the group chip, and keeps held items out of Issue all', async () => {
    const { user } = portal(due([HELD, PLAIN]));
    const group = await screen.findByTestId(`due-group-${C1}`);
    expect(within(group).getByTestId(`due-held-${E1}`)).toHaveTextContent('Held');
    expect(within(group).queryByTestId(`due-issue-${E1}`)).toBeNull();
    expect(within(group).getByTestId(`due-held-chip-${C1}`)).toHaveTextContent('Held · 1');
    // Issue all counts what it would issue: the held one waits for its decision.
    await user.click(within(group).getByTestId(`due-issue-all-${C1}`));
    expect(screen.getByText('Issue 1 document for Al-Quds Bakery? Issuing is final.')).toBeInTheDocument();
  });

  it('Issue all that ends held opens the panel at Held · 1 of n, and never sends the held item again', async () => {
    const { api, user } = portal(due([HELD, PLAIN]), {
      'POST /v1/documents-due/issue': (req) => {
        const [first] = (req.body as { items: unknown[] }).items;
        return ok({ results: [{ entry: first, status: 'held', reason: 'ALLOCATION_HELD', document: null, heldKey: 'key-9' }], issued: 0 });
      },
    });
    await user.click(await screen.findByTestId(`due-issue-all-${C1}`));
    await user.click(screen.getByRole('button', { name: 'Issue 1' }));
    const panel = await screen.findByTestId('held-panel');
    expect(screen.getByRole('dialog', { name: 'Held · 1 of 1' })).toBeInTheDocument();
    expect(within(panel).getByText('The Tax Authority put the allocation number on hold. Nothing was issued.')).toBeInTheDocument();
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/documents-due/issue');
    expect(post?.body).toEqual({ customerId: C1, items: [{ kind: 'owed', id: E3 }] });
    expect(trackPortal).toHaveBeenCalledWith('issue_held_panel_opened', { via: 'issue_all', count: 1 });
  });

  it('the chip opens the panel; Next and Back walk the held items; each shows its own choices', async () => {
    const { user } = portal(due([HELD, APPROVED]));
    await user.click(await screen.findByTestId(`due-held-chip-${C1}`));
    const dialog = await screen.findByRole('dialog', { name: 'Held · 1 of 2' });
    expect(within(dialog).getByTestId('held-manual')).toHaveTextContent('Enter a number by hand');
    expect(within(dialog).getByTestId('held-cancel')).toHaveTextContent('Cancel the invoice');
    expect(within(dialog).queryByTestId('held-issueWithout')).toBeNull();
    expect(within(dialog).getByTestId('held-back')).toBeDisabled();
    await user.click(within(dialog).getByTestId('held-next'));
    const second = await screen.findByRole('dialog', { name: 'Held · 2 of 2' });
    expect(within(second).getByText('Your accountant approved issuing the held invoice without a number.')).toBeInTheDocument();
    expect(within(second).getByTestId('held-issueWithout')).toHaveTextContent('Issue without a number');
    expect(within(second).queryByTestId('held-manual')).toBeNull();
    expect(within(second).getByTestId('held-next')).toBeDisabled();
    expect(trackPortal).toHaveBeenCalledWith('issue_held_panel_opened', { via: 'chip', count: 2 });
  });

  it('a held row opens the panel at its own place', async () => {
    const { user } = portal(due([HELD, APPROVED]));
    await user.click(await screen.findByTestId(`due-held-${E2}`));
    expect(await screen.findByRole('dialog', { name: 'Held · 2 of 2' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('issue_held_panel_opened', { via: 'row', count: 2 });
  });

  it('Cancel the invoice confirms in place, then sends the owner’s one choice for that hold', async () => {
    const { api, user } = portal(due([HELD]), { 'POST /v1/issuing/allocation-decisions': () => new Response(null, { status: 204 }) });
    await user.click(await screen.findByTestId(`due-held-chip-${C1}`));
    await user.click(await screen.findByTestId('held-cancel'));
    expect(api.count('POST /v1/issuing/allocation-decisions')).toBe(0);
    expect(screen.getByText('Cancel the invoice?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel the invoice' }));
    await waitFor(() => expect(api.count('POST /v1/issuing/allocation-decisions')).toBe(1));
    const sent = api.calls.find((c) => c.url.pathname === '/v1/issuing/allocation-decisions');
    expect(sent?.body).toEqual({ heldKey: 'key-1', choice: 'CANCEL' });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('issue_allocation_decision', { choice: 'cancel', by: 'owner', result: 'done', where: 'issue_all' }));
  });

  it('an approved item issues without a number: one confirm, then the item goes again with its hold’s key', async () => {
    const { api, user } = portal(due([APPROVED]), {
      'POST /v1/documents-due/issue': (req) => {
        const [first] = (req.body as { items: unknown[] }).items;
        return ok({ results: [{ entry: first, status: 'issued', reason: null, document: null }], issued: 1 });
      },
    });
    await user.click(await screen.findByTestId(`due-held-chip-${C1}`));
    await user.click(await screen.findByTestId('held-issueWithout'));
    expect(api.count('POST /v1/documents-due/issue')).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Issue without a number' }));
    await waitFor(() => expect(api.count('POST /v1/documents-due/issue')).toBe(1));
    const post = api.calls.find((c) => c.url.pathname === '/v1/documents-due/issue');
    expect(post?.body).toEqual({ customerId: C1, items: [{ kind: 'owed', id: E2, heldKey: 'key-2' }] });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('issue_allocation_decision', { choice: 'continue', by: 'owner', result: 'done', where: 'issue_all' }));
  });

  it('Enter a number by hand closes the panel and opens the issue drawer for that entry', async () => {
    const { user } = portal(due([HELD]));
    await user.click(await screen.findByTestId(`due-held-chip-${C1}`));
    await user.click(await screen.findByTestId('held-manual'));
    expect(screen.queryByTestId('held-panel')).toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
  });
});
