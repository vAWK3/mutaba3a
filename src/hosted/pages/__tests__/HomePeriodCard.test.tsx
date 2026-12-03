import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-604 (MUT-601, option A): Home's Waiting lane carries the rhythm question while the ask is due, and the period card
 * (counts and a due date, no amounts) once a period has ended; Send is the existing Done.
 */
const HOME = `/p/${ORG_A}`;
const STATUS = `GET /v1/profiles/${ORG_A}/period-status`;
const RHYTHM = `PUT /v1/profiles/${ORG_A}/reporting-rhythm`;
const ANSWER = `POST /v1/profiles/${ORG_A}/prompts/rhythm/answer`;
const DONE = `POST /v1/profiles/${ORG_A}/vat-periods/2026-B5/done`;
const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const ended = (over: Record<string, unknown> = {}) => ({
  key: '2026-B5', kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-15',
  state: 'OPEN', note: null, askedCount: 0, missingCount: null, counts: { expenses: 41, withReceipt: 38, toFile: 4 }, ...over,
});
const status = (over: Record<string, unknown> = {}) => ({
  profileId: ORG_A, rhythm: { kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 15, effectiveKind: 'BIMONTHLY', editable: true },
  period: { previous: ended(), current: null }, counts: { unsorted: 0, receiptsToReview: 0, overdueClients: 0 }, countsAsOf: new Date().toISOString(),
  accountant: { state: 'active' }, prompts: { rhythm: { due: false }, inviteAccountant: { due: true } }, schedulesReminders: true,
  reminderDefaults: { slot: 'morning', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: true, dailyCheckin: true } }, ...over,
});

function portal(routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([OWN])),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(HOME), api };
}

describe('home: the period card and the rhythm question (MUT-604)', () => {
  it('shows an ended period with its count and due day, File what\'s left and Send as it is, and no amount', async () => {
    portal({ [STATUS]: () => ok(status()) });
    const card = await screen.findByRole('heading', { name: 'Sep – Oct 2026 is over' });
    const group = card.closest('section')!;
    expect(within(group).getByText('4 receipts to file · due Nov 15')).toBeInTheDocument();
    expect(within(group).getByRole('link', { name: 'File what’s left' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Send as it is' })).toBeInTheDocument();
    expect(group.textContent).not.toMatch(/[₪$€]/);
  });

  it('Send posts the existing Done once', async () => {
    const { api, user } = portal({ [STATUS]: () => ok(status({ period: { previous: ended({ counts: { expenses: 41, withReceipt: 41, toFile: 0 } }), current: null } })), [DONE]: () => ok({}) });
    const card = await screen.findByRole('heading', { name: 'Sep – Oct 2026 is complete' });
    await user.click(within(card.closest('section')!).getByRole('button', { name: 'Send to my accountant' }));
    expect(api.count(DONE)).toBe(1);
  });

  it('without an accountant on MTB3A, Send opens Sharing\'s invite instead of Done', async () => {
    portal({ [STATUS]: () => ok(status({ accountant: { state: 'none' } })) });
    const card = await screen.findByRole('heading', { name: 'Sep – Oct 2026 is over' });
    expect(within(card.closest('section')!).getByRole('link', { name: 'Send as it is' })).toHaveAttribute('href', expect.stringContaining('/you/sharing'));
  });

  it('a sent period is a quiet line with no action', async () => {
    portal({ [STATUS]: () => ok(status({ period: { previous: ended({ state: 'CLIENT_DONE' }), current: null } })) });
    const line = await screen.findByRole('heading', { name: 'Waiting for your accountant' });
    expect(within(line.closest('section')!).queryByRole('button')).toBeNull();
  });

  it('the accountant asks for receipts: count, note, Send again and I don\'t have them', async () => {
    portal({ [STATUS]: () => ok(status({ period: { previous: ended({ state: 'MORE_NEEDED', askedCount: 3, note: 'Bank ones' }), current: null } })) });
    const card = (await screen.findByText('3 receipts · Sep – Oct 2026')).closest('section')!;
    expect(within(card).getByText('“Bank ones”')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Send again' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'I don’t have them' })).toBeInTheDocument();
  });

  it('asks the rhythm while the ask is due: Save writes it, Later hides it', async () => {
    const unset = { kind: null, setBy: null, recordsDueDay: 15, effectiveKind: 'NONE', editable: true };
    const { api, user } = portal({
      [STATUS]: () => ok(status({ rhythm: unset, period: null, prompts: { rhythm: { due: true }, inviteAccountant: { due: true } } })),
      [RHYTHM]: () => ok({ ...unset, kind: 'BIMONTHLY', setBy: 'OWNER' }),
      [ANSWER]: () => ok({ due: false }),
    });
    const form = (await screen.findByRole('group', { name: 'How often does your accountant need it?' })).closest('form')!;
    await user.click(within(form).getByRole('radio', { name: 'Every two months' }));
    expect(within(form).getByLabelText('By which day of the next month?')).toHaveValue('15');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(api.count(RHYTHM)).toBe(1);
    expect(api.calls.find((c) => c.url.pathname.endsWith('/reporting-rhythm'))?.body).toEqual({ kind: 'BIMONTHLY', recordsDueDay: 15 });
  });

  it('Later answers the ask and does not save', async () => {
    const unset = { kind: null, setBy: null, recordsDueDay: 15, effectiveKind: 'NONE', editable: true };
    const { api, user } = portal({ [STATUS]: () => ok(status({ rhythm: unset, period: null, prompts: { rhythm: { due: true }, inviteAccountant: { due: true } } })), [ANSWER]: () => ok({ due: false }) });
    await user.click(await screen.findByRole('button', { name: 'Later' }));
    expect(api.count(ANSWER)).toBe(1);
    expect(api.count(RHYTHM)).toBe(0);
  });

  it('shows neither where reminders are off (the status answers 404)', async () => {
    portal({ [STATUS]: () => fail(404, 'NOT_FOUND') });
    expect(await screen.findByRole('region', { name: 'Waiting for you' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'How often does your accountant need it?' })).toBeNull();
  });
});
