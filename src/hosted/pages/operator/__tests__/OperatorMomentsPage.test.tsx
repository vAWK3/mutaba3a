import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me, OperatorMoment, OperatorMoments } from '../../../api/client';
import { fail, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import en from '../../../i18n/en.json';
import ar from '../../../i18n/ar.json';

/**
 * MUT-1232 (epic MUT-1222): Operator › Moments. The server is stubbed with what it would answer: every moment with its
 * switch and its 30 and 90 day numbers. The page shows shown, answers by answer, the goal rate and the holdout's, a rate
 * over too few people as "Under 5", locked switches for required and consent moments, and toggles a switch in place.
 */
const NOW = new Date('2026-12-20T12:00:00.000Z');
const OPEN_WINDOW = '2026-12-20T12:09:00.000Z';

const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};

const stats = (over: Partial<OperatorMoment['stats']['days30']> = {}): OperatorMoment['stats']['days30'] => ({
  shown: 0,
  people: 0,
  answered: {},
  goalPeople: 0,
  goalRate: null,
  holdoutPeople: 0,
  holdoutGoalPeople: 0,
  holdoutGoalRate: null,
  ...over,
});

const moment = (over: Partial<OperatorMoment> = {}): OperatorMoment => ({
  id: 'tip.scan',
  class: 'discovery',
  surfaces: ['phone', 'portal'],
  interrupting: true,
  sourceKind: 'prompt',
  group: 'capture',
  enabled: true,
  updatedBy: null,
  updatedAt: null,
  counts: { shown: 0, answered: 0, sent: 0, opened: 0, goal: 0, suppressed: 0 },
  goal: { id: 'receipt_scanned', windowDays: 14, comparable: true },
  stats: {
    days30: stats({ shown: 120, people: 100, answered: { accept: 40, stop: 6 }, goalPeople: 31, goalRate: 0.31, holdoutPeople: 11, holdoutGoalPeople: 2, holdoutGoalRate: 0.18 }),
    days90: stats({ shown: 300, people: 240, answered: { accept: 90 }, goalPeople: 60, goalRate: 0.25, holdoutPeople: 20, holdoutGoalPeople: 3, holdoutGoalRate: 0.15 }),
  },
  ...over,
});

const list = (moments: OperatorMoment[]): OperatorMoments => ({ catalogVersion: '1.3.0', engine: true, holdoutPct: 10, minPeople: 5, stepUpUntil: OPEN_WINDOW, moments, changes: [] });

function portal(data: OperatorMoments | Response, extra: Parameters<typeof stubApi>[0] = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/firm-requests': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/moments': () => (data instanceof Response ? data : ok(data)),
    ...extra,
  });
  return { ...renderPortal('/operator/moments'), api };
}
const row = async (id: string) => within(await screen.findByText(id).then((el) => el.closest('[data-moment]') as HTMLElement));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Operator › Moments (MUT-1232)', () => {
  it('has its own tab and shows shown, the answers, the goal rate and the holdout rate for 30 days, then 90', async () => {
    const { user } = portal(list([moment()]));
    expect(await screen.findByRole('link', { name: 'Moments' })).toHaveAttribute('aria-current', 'page');
    const tip = await row('tip.scan');
    expect(tip.getByText(/Shown/)).toHaveTextContent('Shown 120 · Accepted 40 · Stopped 6');
    expect(tip.getByText(/^Goal/)).toHaveTextContent('Goal 31% · Holdout 18%');
    expect(screen.getByText('Holdout 10%')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '90 days' }));
    expect((await row('tip.scan')).getByText(/^Goal/)).toHaveTextContent('Goal 25% · Holdout 15%');
  });

  it('reads "Under 5 people" for a rate over too few, a dash for none, and omits the holdout where it cannot compare', async () => {
    portal(
      list([
        moment({ stats: { days30: stats({ shown: 4, people: 4, goalPeople: 2 }), days90: stats() } }),
        moment({ id: 'ask.app_lock', goal: { id: 'app_lock_on', windowDays: 14, comparable: false }, stats: { days30: stats({ shown: 9, people: 9, goalPeople: 3, goalRate: 0.333 }), days90: stats() } }),
        moment({ id: 'tip.portal', stats: { days30: stats(), days90: stats() } }),
      ]),
    );
    expect((await (await row('tip.scan')).getByText(/^Goal/)).textContent).toContain('Under 5 people');
    const lock = await row('ask.app_lock');
    expect(lock.getByText(/^Goal/)).toHaveTextContent(/^Goal 33%$/);
    expect((await row('tip.portal')).getByText(/^Goal/)).toHaveTextContent('Goal – · Holdout –');
  });

  it('toggles the switch in place: PUT, then the row reads off with its date', async () => {
    const { user, api } = portal(list([moment()]), {
      'PUT /v1/operator/moments/tip.scan': () => ok({ id: 'tip.scan', enabled: false, changed: true, updatedBy: 'operator:1', updatedAt: NOW.toISOString() }),
    });
    const tip = await row('tip.scan');
    const toggle = tip.getByRole('switch');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(api.count('PUT /v1/operator/moments/tip.scan')).toBe(1));
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ enabled: false });
    await waitFor(async () => expect((await row('tip.scan')).getByRole('switch')).toHaveAttribute('aria-checked', 'false'));
    expect((await row('tip.scan')).getByText(/Off since/)).toBeInTheDocument();
  });

  it('keeps the switch where it was and says so when the change does not go through', async () => {
    const { user } = portal(list([moment()]), { 'PUT /v1/operator/moments/tip.scan': () => fail(500, 'INTERNAL') });
    const tip = await row('tip.scan');
    await user.click(tip.getByRole('switch'));
    expect(await screen.findByRole('alert')).toHaveTextContent("That didn't go through");
    expect((await row('tip.scan')).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });

  it('locks the switch of required and consent moments', async () => {
    portal(list([moment({ id: 'gate.terms', class: 'required' }), moment({ id: 'consent.usage_analytics', class: 'consent' }), moment()]));
    expect((await row('gate.terms')).getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
    expect((await row('consent.usage_analytics')).getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
    expect((await row('tip.scan')).getByRole('switch')).not.toHaveAttribute('aria-disabled');
  });

  it('opens in Arabic, right to left, with its words', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(list([moment()]));
    expect(await screen.findByRole('link', { name: 'اللحظات' })).toHaveAttribute('aria-current', 'page');
    expect(document.documentElement.dir).toBe('rtl');
    const tip = await row('tip.scan');
    expect(tip.getByText(/^الهدف/)).toBeInTheDocument();
  });

  it('says so when there are no moments', async () => {
    portal(list([]));
    expect(await screen.findByRole('heading', { name: 'No moments' })).toBeInTheDocument();
  });

  it('shows an error, not an empty list, when the server fails', async () => {
    portal(fail(500, 'INTERNAL'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('is reachable by keyboard: the switch is a focusable button', async () => {
    const { user } = portal(list([moment()]));
    const tip = await row('tip.scan');
    tip.getByRole('switch').focus();
    expect(tip.getByRole('switch')).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(tip.getByRole('switch')).not.toHaveFocus();
  });
});

describe('Operator › Moments, one person (MUT-1230)', () => {
  const learned = { rhythm: 'batcher' as const, multiplier: 0.8, pushHour: 9, computedAt: '2026-12-19T08:00:00.000Z' };
  const person = (over: Partial<{ learning: boolean; learned: typeof learned | null; account: { id: string; email: string; displayName: string } | null }> = {}) => ({
    account: { id: '00000000-0000-4000-8000-000000000001', email: 'sami@example.test', displayName: 'Sami' },
    learning: true,
    learned,
    ...over,
  });
  const lookup = async (user: ReturnType<typeof portal>['user'], email: string) => {
    await user.type(await screen.findByLabelText('Email'), `${email}{Enter}`);
  };

  it('AC3: shows the learned rhythm, multiplier, best push hour and when it was computed for the address asked', async () => {
    const { user, api } = portal(list([moment()]), { 'GET /v1/operator/moments/person': () => ok(person()) });
    await lookup(user, 'sami@example.test');
    expect(await screen.findByText('Month-end')).toBeInTheDocument();
    expect(screen.getByText('0.8')).toBeInTheDocument();
    expect(screen.getByText('09:00')).toBeInTheDocument();
    expect(screen.getByText('sami@example.test')).toBeInTheDocument();
    expect(api.calls.find((c) => c.url.pathname === '/v1/operator/moments/person')?.url.searchParams.get('email')).toBe('sami@example.test');
    expect(screen.queryByText('Not applied')).not.toBeInTheDocument();
  });

  it('says so when learning is off, and shows dashes for a person with no profile yet', async () => {
    const { user } = portal(list([moment()]), { 'GET /v1/operator/moments/person': () => ok(person({ learning: false, learned: null })) });
    await lookup(user, 'sami@example.test');
    expect(await screen.findByText('Not applied')).toBeInTheDocument();
    expect(screen.queryByText('Month-end')).not.toBeInTheDocument();
  });

  it('says No account for an address with none', async () => {
    const { user } = portal(list([moment()]), { 'GET /v1/operator/moments/person': () => ok(person({ account: null, learned: null })) });
    await lookup(user, 'nobody@example.test');
    expect(await screen.findByRole('heading', { name: 'No account' })).toBeInTheDocument();
  });

  it('reads nothing until an address is submitted', async () => {
    const { api } = portal(list([moment()]));
    await screen.findByLabelText('Email');
    expect(api.calls.some((c) => c.url.pathname === '/v1/operator/moments/person')).toBe(false);
  });

  it('has the same words in English and Arabic', () => {
    const person_ = (dict: unknown) => JSON.stringify((dict as { hosted: { operator: { moments: { person: Record<string, unknown> } } } }).hosted.operator.moments.person, (_k, v) => (typeof v === 'string' ? '' : v));
    expect(person_(ar)).toEqual(person_(en));
  });
});

describe('Operator › Moments words (MUT-1232)', () => {
  const keys = (dict: unknown) => Object.keys((dict as { hosted: { operator: { moments: Record<string, unknown> } } }).hosted.operator.moments).sort();
  it('has the same keys in English and Arabic, and a word for every class, surface and answer the server sends', () => {
    expect(keys(ar)).toEqual(keys(en));
    const m = en.hosted.operator.moments;
    expect(Object.keys(m.class).sort()).toEqual(['accountant', 'celebration', 'commercial', 'consent', 'discovery', 'required', 'service']);
    expect(Object.keys(m.surface).sort()).toEqual(['phone', 'portal', 'push']);
    expect(Object.keys(m.answer).sort()).toEqual(['accept', 'fewer_like_this', 'ignored', 'later', 'none', 'stop', 'undo']);
  });
});
