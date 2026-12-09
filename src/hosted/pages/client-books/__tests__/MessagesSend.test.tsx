import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, MessageSend } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-983: the send drawer (four steps) and the Scheduled and Sent lists. */

const RANA = '55555555-5555-4555-8555-555555555555';
const LINA = '66666666-6666-4666-8666-666666666666';
const TEMPLATE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SEND_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const book = (profileId: string, name: string): AccountantClientWithStats =>
  ({ profileId, name, ownerName: name, sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, needsPlan: false, entriesThisMonth: 1, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0 }) as AccountantClientWithStats;
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });

const recipients = (extra: Record<string, unknown> = {}) => ({
  count: 2,
  recipients: [
    { profileId: RANA, name: 'Rana', locale: 'ar', missing: [], channels: ['app', 'push'], excluded: null },
    { profileId: LINA, name: 'Lina', locale: 'ar', missing: ['vatDueDate'], channels: ['app', 'email'], excluded: null },
  ],
  cap: { used: 38, scheduledThisMonth: 0, limit: 300, after: 40 },
  ...extra,
});
const sendRow = (over: Partial<MessageSend> = {}): MessageSend => ({ id: SEND_ID, status: 'SCHEDULED', failedReason: null, templateId: TEMPLATE, templateVersion: 1, bodies: { en: 'Hi there' }, filter: { kind: 'all' }, scheduledFor: '2026-12-10T07:00:00.000Z', whatsapp: false, recipientCount: 1, createdAt: '2026-12-03T09:00:00.000Z', sentAt: null, cancelledAt: null, holdUntil: null, ...over });

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [book(RANA, 'Rana'), book(LINA, 'Lina')] }),
    'GET /v1/clients/message-settings': () => ok({ officeName: null }),
    'GET /v1/clients/message-templates': () => ok({ items: [{ id: TEMPLATE, name: 'Receipts', currentVersion: 1, version: 1, bodies: { en: 'Hi {{clientName}}' }, copiedFromStarter: null, createdAt: '2026-12-03T09:00:00.000Z', updatedAt: '2026-12-03T09:00:00.000Z' }] }),
    'GET /v1/clients/message-templates/starters': () => ok({ items: [] }),
    'POST /v1/clients/messages/recipients': () => ok(recipients()),
    'POST /v1/clients/messages/preview': () => ok({ locale: 'ar', text: 'Hi Rana', missing: [] }),
    'GET /v1/clients/messages': () => ok({ items: [], nextAfter: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const posts = (api: ReturnType<typeof stubApi>) => api.calls.filter((call) => call.method === 'POST' && call.url.pathname === '/v1/clients/messages');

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

async function toCheck(user: ReturnType<typeof portal>['user']) {
  await user.click(await screen.findByTestId('send-message-button'));
  await user.click(await screen.findByTestId('source-template'));
  await user.click(screen.getByTestId('send-next'));
  await waitFor(() => expect(screen.getByTestId('who-count')).toHaveTextContent('Clients: 2'));
  await user.click(screen.getByTestId('send-next'));
  await screen.findByTestId('check-count');
}

describe('the send drawer', () => {
  it('walks Message, Who, Check, Send, and sends nothing before the step-4 button', async () => {
    const { user, api } = portal('/client-books?send=1&view=messages');
    await toCheck(user);
    expect(posts(api)).toHaveLength(0);
    // Lina misses her VAT due date: left out by default, so one client goes
    expect(screen.getByTestId('check-count')).toHaveTextContent('Clients: 2');
    expect(screen.getByTestId('check-cap')).toHaveTextContent('40 of 300 this month');
    expect(screen.getByTestId('check-channels')).toHaveTextContent('App 2 · Notification 1 · Email 1');
    expect(within(screen.getByTestId('check-missing-row')).getByRole('button', { name: 'Leave out' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('send-next'));
    expect(posts(api)).toHaveLength(0);
    expect(screen.getByTestId('send-submit')).toHaveTextContent('Send to 1 clients');
  });

  it('sends the listed ids with an Idempotency-Key, Send anyway for the one missing a detail, and counts the send', async () => {
    const { user, api } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages': () => ok(sendRow({ status: 'SENT', recipientCount: 2 }), 201) });
    await toCheck(user);
    await user.click(within(screen.getByTestId('check-missing-row')).getByRole('button', { name: 'Send anyway' }));
    await user.click(screen.getByTestId('send-next'));
    expect(screen.getByTestId('send-submit')).toHaveTextContent('Send to 2 clients');
    await user.click(screen.getByTestId('send-submit'));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    const sent = posts(api)[0];
    expect(sent.headers.get('Idempotency-Key')).toMatch(/[0-9a-f-]{36}/);
    expect(sent.body).toEqual({ message: { templateId: TEMPLATE }, filter: { kind: 'all' }, confirmedIds: [RANA, LINA], sendAnyway: [LINA], whatsapp: false });
    await waitFor(() => expect(screen.queryByTestId('send-submit')).toBeNull());
    expect(trackPortal).toHaveBeenCalledWith('acct_msg_sent', { recipients_bucket: 'up_to_5', scheduled: false, used_template: true, channels: 'app_push_email' });
  });

  it('MUT-1405: a night send says push and email go at 08:30, on Check and on Send, and nothing when they go at once', async () => {
    const { user } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages/recipients': () => ok(recipients({ holdUntil: '2026-12-09T06:30:00.000Z' })) });
    await toCheck(user);
    expect(screen.getByTestId('hold-note')).toHaveTextContent('Push and email at 08:30');
    await user.click(screen.getByTestId('send-next'));
    expect(await screen.findByTestId('hold-note')).toHaveTextContent('Push and email at 08:30');
  });

  it('MUT-1405: no hold line when push and email go at once', async () => {
    const { user } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages/recipients': () => ok(recipients({ holdUntil: null })) });
    await toCheck(user);
    expect(screen.queryByTestId('hold-note')).toBeNull();
  });

  it('goes back to Check with the new list when the recipients changed', async () => {
    const { user } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages': () => fail(409, 'RECIPIENTS_CHANGED', { count: 1 }) });
    await toCheck(user);
    await user.click(screen.getByTestId('send-next'));
    await user.click(screen.getByTestId('send-submit'));
    expect(await screen.findByText('The count changed')).toBeInTheDocument();
    expect(screen.getByTestId('check-count')).toBeInTheDocument();
  });

  it('shows the monthly limit and sends nothing more when the plan limit refuses', async () => {
    const { user } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages': () => fail(409, 'PLAN_LIMIT', { limit: 'accountantMessages', used: 299, cap: 300 }) });
    await toCheck(user);
    await user.click(screen.getByTestId('send-next'));
    await user.click(screen.getByTestId('send-submit'));
    expect(await screen.findByText("This month's message limit reached: 299 of 300")).toBeInTheDocument();
  });

  it('schedules for a day and a half-hour time, as a Jerusalem instant', async () => {
    const { user, api } = portal('/client-books?send=1&view=messages', { 'POST /v1/clients/messages': () => ok(sendRow(), 201) });
    await toCheck(user);
    await user.click(screen.getByTestId('send-next'));
    await user.click(screen.getByTestId('when-schedule'));
    expect(screen.getByTestId('send-submit')).toBeDisabled();
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await user.type(screen.getByTestId('send-day'), day);
    await user.selectOptions(screen.getByTestId('send-time'), '09:30');
    await waitFor(() => expect(screen.getByTestId('send-submit')).toBeEnabled());
    await user.click(screen.getByTestId('send-submit'));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(String((posts(api)[0].body as { scheduledFor: string }).scheduledFor)).toMatch(/T0[67]:30:00\.000Z$/);
  });
});

describe('the Scheduled and Sent lists', () => {
  it('cancels a scheduled send in the row and drops it from the list', async () => {
    let cancelled = false;
    const { user } = portal('/client-books?view=messages&tab=scheduled', {
      'GET /v1/clients/messages': () => ok({ items: cancelled ? [] : [sendRow()], nextAfter: null }),
      [`POST /v1/clients/messages/${SEND_ID}/cancel`]: () => ((cancelled = true), ok(sendRow({ status: 'CANCELLED' }))),
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel send' }));
    expect(await screen.findByText('Cancel this send?')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Cancel send' }).at(-1)!);
    expect(await screen.findByText('No scheduled messages')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('acct_msg_scheduled_cancelled', {});
  });

  it('opens a sent message, names a skipped reason and retries one failed client', async () => {
    let retried = false;
    const detail = () =>
      ok({
        ...sendRow({ status: 'SENT' }),
        rows: [
          { messageId: 'm1', profileId: RANA, name: 'Rana', locale: 'ar', missing: [], read: true, retryable: false, deliveries: [{ channel: 'app', status: 'SENT', reason: null, notBefore: null }, { channel: 'push', status: 'SKIPPED', reason: 'NO_DEVICE', notBefore: null }] },
          { messageId: 'm2', profileId: LINA, name: 'Lina', locale: 'ar', missing: [], read: false, retryable: !retried, deliveries: [{ channel: 'email', status: retried ? 'SENT' : 'FAILED', reason: null, notBefore: null }] },
        ],
      });
    const { user } = portal('/client-books?view=messages&tab=sent', {
      'GET /v1/clients/messages': () => ok({ items: [sendRow({ status: 'SENT' })], nextAfter: null }),
      [`GET /v1/clients/messages/${SEND_ID}`]: detail,
      [`POST /v1/clients/messages/${SEND_ID}/messages/m2/retry`]: () => ((retried = true), new Response(null, { status: 204 })),
    });
    await user.click(await screen.findByText('Hi there'));
    const rows = await screen.findAllByTestId('detail-row');
    expect(within(rows[0]).getByTestId('pill-push')).toHaveTextContent('Notification · Skipped · No device');
    expect(within(rows[1]).getByTestId('pill-email')).toHaveTextContent('Email · Failed');
    await user.click(within(rows[1]).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(screen.getAllByTestId('detail-row')[1]).getByTestId('pill-email')).toHaveTextContent('Email · Sent'));
  });
});

describe('MUT-1408: the Who step searches the clients it lists', () => {
  const withIdentity = (over: Partial<AccountantClientWithStats>) => ({ ...book(over.profileId!, over.name!), ...over }) as AccountantClientWithStats;

  it('filters the Pick list by company number, keeps the ticks, and shows the number before the name', async () => {
    const rana = withIdentity({ profileId: RANA, name: 'Rana', clientNumber: 101, identity: { legalName: 'Rana Ltd', tradeName: null, businessType: 'COMPANY', companyNumber: '515234567', idLast4: null, withholdingFileNumber: null, changedByClient: [] } as never });
    const lina = withIdentity({ profileId: LINA, name: 'Lina', clientNumber: 204 });
    const { user } = portal('/client-books?send=1&view=messages', {
      'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), user: { ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])).user, features: ['client_identity'] }, clients: [] }),
      'GET /v1/clients': () => ok({ items: [rana, lina] }),
    });
    await user.click(await screen.findByTestId('source-template'));
    await user.click(screen.getByTestId('send-next'));
    await user.click(await screen.findByTestId('who-pick'));
    const lists = await screen.findAllByRole('listitem');
    expect(lists.some((li) => li.textContent === '101Rana')).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /Lina/ }));
    await user.type(screen.getByPlaceholderText('Name, number, ID or phone'), '515-234');
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: /Lina/ })).toBeNull());
    expect(screen.getByRole('checkbox', { name: /Rana/ })).not.toBeChecked();
    await user.clear(screen.getByPlaceholderText('Name, number, ID or phone'));
    expect(await screen.findByRole('checkbox', { name: /Lina/ })).toBeChecked();
  });
});
