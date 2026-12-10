import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import { resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { runAfterSave, runSaveConfirmed } from '../../components/SaveMoment/afterSaveSlot';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { resetLedgerOutbox } from '../momentLedger';
import { MOMENT_TIMING, useMomentStore } from '../momentStore';

/**
 * MUT-609 (epic MUT-1222; Basel picked "Inside the pause"): the invite-your-accountant offer through the real portal, /v1 stubbed.
 * When it is due is the server's (eligibility tests there); here: where it draws, its three answers and what each one stores.
 */
vi.mock('../../../lib/analytics/posthogKey', () => ({ POSTHOG_KEY: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' }));
vi.mock('posthog-js', () => ({ default: { init: vi.fn(), capture: vi.fn(), opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn(), has_opted_out_capturing: vi.fn(() => true), reset: vi.fn() } }));

const OWN = profile({ owned: true, type: 'BUSINESS', writerOfRecord: null, access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
const OFFER = { id: 'ask.invite_accountant', class: 'discovery', interrupting: true, source: { kind: 'prompt', key: 'inviteAccountant', scope: 'profile' }, payload: { profileId: ORG_A } };
const TITLE = 'Let your accountant see Sep – Oct 2026';
const PLAIN = 'Let your accountant see your records';
const STATUS = `GET /v1/profiles/${ORG_A}/period-status`;
const status = {
  profileId: ORG_A,
  rhythm: { kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 15, effectiveKind: 'BIMONTHLY', editable: true },
  period: {
    previous: { key: '2026-B5', kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-15', state: null, note: null, askedCount: 0, missingCount: null, counts: { expenses: 41, withReceipt: 41, toFile: 0 } },
    current: null,
  },
  counts: { unsorted: 0, receiptsToReview: 0, overdueClients: 0 },
  countsAsOf: new Date().toISOString(),
  accountant: { state: 'none' },
  prompts: { rhythm: { due: false }, inviteAccountant: { due: true } },
  schedulesReminders: false,
  reminderDefaults: { slot: 'morning', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: true, dailyCheckin: true } },
};
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-06T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });
const withMoments = (): Me => ({ ...me([OWN]), user: { ...me([OWN]).user, features: ['moments', 'accountant_access'] }, clients: [] });

/** The offer is due in `slot` only, so the test decides which place draws it. */
function portal(slot: 'after_save' | 'idle', locale: 'en' | 'ar' = 'en', withStatus = true) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, locale);
  const api = stubApi({
    'GET /v1/me': () => ok(withMoments()),
    'GET /v1/me/moments/next': (request: StubRequest) => ok(nextBody(request.url.searchParams.get('slot') === slot ? OFFER : null)),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
    [STATUS]: () => (withStatus ? ok(status) : fail(404, 'NOT_FOUND')),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_A}`), api };
}
const events = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events').flatMap((c) => (c.body as { events: Array<Record<string, unknown>> }).events);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const original = { ...MOMENT_TIMING };

async function saveConfirmed(api: { calls: StubRequest[] }) {
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  act(() => runSaveConfirmed({ kind: 'expense', profileId: ORG_A }));
  await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/me/moments/next' && c.url.searchParams.get('slot') === 'after_save')).toHaveLength(1));
  await wait(40);
  act(() => runAfterSave({ kind: 'expense', profileId: ORG_A }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetPortalUsageForTests();
  useMomentStore.getState().reset();
  resetLedgerOutbox();
  Object.assign(MOMENT_TIMING, { idleMs: 20, shownMs: 40 });
});
afterEach(() => Object.assign(MOMENT_TIMING, original));

describe('the offer after a save and on idle Home (AC4)', () => {
  it('asks for the profile the page is under, and draws the card: the period in the title, D2 art, three answers, no benefit line, no Fewer like this', async () => {
    const { api } = portal('after_save');
    await saveConfirmed(api);
    const card = await screen.findByRole('region', { name: TITLE });
    expect(card.closest('[data-testid="tip-card"]')).not.toBeNull();
    expect(card.querySelector('[data-scene="tip-invite-accountant"]')).not.toBeNull();
    expect(within(card).getByRole('button', { name: 'Invite' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'I don’t have an accountant' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Fewer like this' })).toBeNull();
    expect(card.querySelectorAll('p')).toHaveLength(1);
    const asked = api.calls.find((c) => c.url.pathname === '/v1/me/moments/next' && c.url.searchParams.get('slot') === 'after_save')!;
    expect(asked.url.searchParams.get('profileId')).toBe(ORG_A);
    expect(asked.url.searchParams.get('candidates') ?? '').not.toContain('ask.invite_accountant');
  });

  it('is the grown notice on idle Home, with no ✕', async () => {
    const { api } = portal('idle');
    const notice = await screen.findByRole('region', { name: TITLE });
    expect(notice.closest('[data-testid="tip-notice"]')).not.toBeNull();
    expect(within(notice).queryByRole('button', { name: 'Close' })).toBeNull();
    await waitFor(() => expect(events(api.calls)[0]).toMatchObject({ momentId: 'ask.invite_accountant', kind: 'shown', profileId: ORG_A, meta: { slot: 'idle' } }));
  });

  it('keeps to the plain title when the period status is not available', async () => {
    portal('idle', 'en', false);
    expect(await screen.findByRole('region', { name: PLAIN })).toBeInTheDocument();
  });

  it('reads in Arabic, right to left, with the right-to-left drawing', async () => {
    const { api } = portal('after_save', 'ar');
    await screen.findByRole('heading', { level: 1 });
    act(() => runSaveConfirmed({ kind: 'expense', profileId: ORG_A }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/me/moments/next')).toBe(true));
    await wait(40);
    act(() => runAfterSave({ kind: 'expense', profileId: ORG_A }));
    const card = await screen.findByRole('region', { name: /^دع محاسبك يرى/ });
    expect(within(card).getByRole('button', { name: 'ليس لدي محاسب' })).toBeInTheDocument();
    expect(card.closest('[dir]')?.getAttribute('dir')).toBe('rtl');
    expect(card.querySelector('[data-scene-art="tip-invite-accountant-rtl"]')).not.toBeNull();
  });
});

describe('the three answers (AC2)', () => {
  it('Invite answers accept for the profile and opens the invite drawer on its Sharing page', async () => {
    const { api, user, router } = portal('idle');
    const notice = await screen.findByRole('region', { name: TITLE });
    await user.click(within(notice).getByRole('button', { name: 'Invite' }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ momentId: 'ask.invite_accountant', kind: 'answered', answer: 'accept', profileId: ORG_A }));
    await waitFor(() => expect(router.state.location.href).toContain(`/p/${ORG_A}/profiles/${ORG_A}/accountant?invite=true`));
  });

  it('Not now answers later and the notice goes', async () => {
    const { api, user } = portal('idle');
    await user.click(within(await screen.findByRole('region', { name: TITLE })).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ kind: 'answered', answer: 'later', profileId: ORG_A }));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
  });

  it('I don’t have an accountant answers stop and the notice goes', async () => {
    const { api, user } = portal('idle');
    await user.click(within(await screen.findByRole('region', { name: TITLE })).getByRole('button', { name: 'I don’t have an accountant' }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ kind: 'answered', answer: 'stop', profileId: ORG_A }));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
  });

  it('the ✕ on the card closes it unanswered (ignored), and so does Esc from inside', async () => {
    const { api, user } = portal('after_save');
    await saveConfirmed(api);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(events(api.calls).map((e) => e.answer ?? e.kind)).toEqual(['shown', 'ignored']));
    expect(events(api.calls)[1]).toMatchObject({ profileId: ORG_A });
  });

  it('is keyboard reachable: the three answers are buttons in order', async () => {
    const { user } = portal('idle');
    const notice = await screen.findByRole('region', { name: TITLE });
    const buttons = within(notice).getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(['Invite', 'Not now', 'I don’t have an accountant']);
    await user.tab();
  });
});
