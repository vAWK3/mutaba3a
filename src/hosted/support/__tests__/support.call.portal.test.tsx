import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_B, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { trackSupport } from '../../analytics/portalAnalytics';
import { resetRequestIdsForTests } from '../requestIds';

/**
 * MUT-1245 (S6, ADR-498; AC 1): a call the team offered, in the person's thread. A callback shows its times and a number
 * to confirm; an online call is one button to Google's page; a booked call is one line. Through the real portal.
 */

vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackSupport: vi.fn() }));

const THREAD = '44444444-4444-4444-8444-444444444444';
const CALL = '66666666-6666-4666-8666-666666666666';
const PAGE = `/p/${ORG_B}/payments`;
const SLOT_A = '2026-12-15T08:30:00.000Z';
const SLOT_B = '2026-12-17T12:00:00.000Z';
const personal = profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null });

function account(): Me {
  const base = me([personal], 'en');
  return { ...base, user: { ...base.user, features: ['support'] } } as Me;
}

const call = (over: Record<string, unknown> = {}) => ({ id: CALL, messageId: 'm2', kind: 'callback', status: 'offered', link: null, slots: [SLOT_A, SLOT_B], slotAt: null, phone: '+972501234567', ...over });

const thread = (callOver: Record<string, unknown> = {}) => {
  const c = call(callOver);
  return {
    id: THREAD,
    category: 'how_to',
    status: 'open',
    replyBy: '2026-12-11T14:00:00.000Z',
    firstReplyAt: null,
    lastMessageAt: '2026-12-10T10:00:00.000Z',
    unread: false,
    createdAt: '2026-12-10T09:00:00.000Z',
    messages: [
      { id: 'm1', from: 'you', staffName: null, fromTeam: false, body: 'Can we talk?', createdAt: '2026-12-10T09:00:00.000Z' },
      { id: 'm2', from: 'staff', staffName: null, fromTeam: true, body: 'Pick a time for our call:', createdAt: '2026-12-10T10:00:00.000Z', call: c },
    ],
    calls: [c],
  };
};

function portal(callOver: Record<string, unknown> = {}, extra: Record<string, Handler> = {}) {
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account()),
    'GET /v1/support/threads': () => ok({ threads: [], nextCursor: null }),
    [`GET /v1/support/threads/${THREAD}`]: () => ok(thread(callOver)),
    [`POST /v1/support/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    ...extra,
  });
  return { ...renderPortal(`${PAGE}?thread=${THREAD}`), api };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-10T10:00:00Z') });
  vi.mocked(trackSupport).mockReset();
  resetRequestIdsForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a callback offer', () => {
  it('shows the times and the number; the pick posts both and the line replaces the form', async () => {
    const booked = thread({ status: 'booked', slotAt: SLOT_A });
    const { user, api } = portal({}, { [`POST /v1/support/threads/${THREAD}/calls/${CALL}/pick`]: () => ok(booked) });
    const dialog = await screen.findByRole('dialog');
    const form = await within(dialog).findByRole('group');
    const times = within(form).getAllByRole('radio');
    expect(times).toHaveLength(2);
    expect(within(dialog).getByLabelText('Phone number')).toHaveValue('+972501234567');
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    await user.click(times[0]!);
    await user.click(confirm);
    await waitFor(() => expect(api.count(`POST /v1/support/threads/${THREAD}/calls/${CALL}/pick`)).toBe(1));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/pick'))!.body).toEqual({ slotAt: SLOT_A, phone: '+972501234567' });
    expect(await within(dialog).findByText(/^Call · /)).toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(trackSupport).toHaveBeenCalledWith('support_call_picked', { kind: 'callback' });
  });

  it('a number the server refuses says so; a time that is gone says so', async () => {
    let answer = fail(422, 'VALIDATION_FAILED');
    const { user } = portal({}, { [`POST /v1/support/threads/${THREAD}/calls/${CALL}/pick`]: () => answer });
    const dialog = await screen.findByRole('dialog');
    const [first] = await within(dialog).findAllByRole('radio');
    await user.click(first!);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(await within(dialog).findByText('Enter the number with its country code')).toBeInTheDocument();
    answer = fail(409, 'CONFLICT');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(await within(dialog).findByText('That time is no longer available')).toBeInTheDocument();
    expect(trackSupport).not.toHaveBeenCalledWith('support_call_picked', expect.anything());
  });
});

describe('an online offer and a booked call', () => {
  it('is one button to the booking page, opened in a new tab', async () => {
    const link = 'https://calendar.app.google/abc123';
    const { user } = portal({ kind: 'online', link, slots: [], phone: null });
    const dialog = await screen.findByRole('dialog');
    const book = await within(dialog).findByRole('link', { name: 'Book a time' });
    expect(book).toHaveAttribute('href', link);
    expect(book).toHaveAttribute('target', '_blank');
    expect(book).toHaveAttribute('rel', expect.stringContaining('noopener'));
    await user.click(book);
    expect(trackSupport).toHaveBeenCalledWith('support_call_link_opened', {});
  });

  it('a booked call is one line with its time, no form', async () => {
    portal({ status: 'booked', slotAt: SLOT_A });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/^Call · .*(10:30|08:30|11:30)/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });

  it('a held or cancelled call shows nothing under the offer', async () => {
    portal({ status: 'cancelled' });
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Pick a time for our call:');
    expect(within(dialog).queryByText(/^Call · /)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
  });
});
