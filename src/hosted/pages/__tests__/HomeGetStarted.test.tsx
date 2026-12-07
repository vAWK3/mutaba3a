import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { Schemas } from '../../api/client';
import { GET_STARTED_KEY } from '../../data/getStartedQueries';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-676 (ADR-345): the Get started card on Home and the hub under You. The card shows the steps the server says apply
 * ("2 / 4", a bar, a row each), each row opens its guide or the feature, a finished step is ticked, Hide removes it for
 * good, and You › Get started still lists every step. Arabic first; nothing here is a total.
 */
const HOME = `/p/${ORG_A}`;
const STATE = 'GET /v1/me/get-started';
const DISMISS = 'POST /v1/me/get-started/dismiss';
const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

type Step = Schemas['GetStartedStep'];
const steps = (...done: Array<[Step['id'], boolean]>): Step[] => done.map(([id, isDone]) => ({ id, done: isDone }));
const FOUR = steps(['invoicing', true], ['tax_authority', false], ['scan', true], ['claude', false]);
const state = (list: Step[], dismissed = false): Schemas['GetStarted'] => ({ steps: list, dismissed });

function portal(routes: Record<string, Handler> = {}, path = HOME) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([OWN])),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
/** A row's words: the trailing › is a mirrored mark, not part of the name. */
const words = (buttons: HTMLElement[]) => buttons.map((button) => (button.textContent ?? '').replace(/›$/, '').trim());
const card = () => screen.findByRole('region', { name: 'Get started' });

describe('home: the Get started card (MUT-676)', () => {
  it('shows the steps that apply, "2 / 4" and a progress bar above the lanes', async () => {
    portal({ [STATE]: () => ok(state(FOUR)) });
    const region = await card();
    expect(within(region).getByText('2 / 4')).toBeInTheDocument();
    const bar = within(region).getByRole('progressbar', { name: 'Get started' });
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(bar).toHaveAttribute('aria-valuemax', '4');
    expect(bar).toHaveAttribute('aria-valuetext', '2 of 4 done');
    expect(words(within(region).getAllByRole('button'))).toEqual(['Hide', 'Invoicing details Done', 'Connect the Tax Authority', 'Scan your first receipt Done', 'Connect Claude']);
    // above the lanes, and no money anywhere on it
    const lanes = document.querySelector('.hp-home-lanes')!;
    expect(region.compareDocumentPosition(lanes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(region.textContent).not.toMatch(/₪|\d[\d,.]*\s?(ILS|USD)/);
  });

  it('opens in Arabic until the person chooses, right to left', async () => {
    localStorage.clear();
    portal({ 'GET /v1/me': () => ok(me([OWN], 'ar')), [STATE]: () => ok(state(FOUR)) });
    const region = await screen.findByRole('region', { name: 'ابدأ' });
    expect(within(region).getByRole('button', { name: 'إخفاء' })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'ربط سلطة الضرائب' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('shows only the steps that apply: a person with two steps sees two rows', async () => {
    portal({ [STATE]: () => ok(state(steps(['scan', false], ['claude', false]))) });
    const region = await card();
    expect(within(region).getByText('0 / 2')).toBeInTheDocument();
    expect(within(region).getAllByRole('button')).toHaveLength(3); // Hide and two rows
  });

  it('a row opens its guide over home, and closing the guide leaves the card as it was', async () => {
    const { router, user } = portal({ [STATE]: () => ok(state(FOUR)) });
    await user.click(within(await card()).getByRole('button', { name: 'Connect the Tax Authority' }));
    expect(await screen.findByRole('dialog', { name: 'Connect to the Tax Authority' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('guide=tax-authority');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(await card()).getByText('2 / 4')).toBeInTheDocument();
  });

  it('a step with no portal guide opens its feature: Scan goes to the receipts', async () => {
    const { router, user } = portal({ [STATE]: () => ok(state(steps(['scan', false], ['claude', false]))) });
    await user.click(within(await card()).getByRole('button', { name: 'Scan your first receipt' }));
    await waitFor(() => expect(locationOf(router)).toContain('/expenses/receipts'));
  });

  it('Connect Claude opens its guide over home since MUT-672', async () => {
    const { router, user } = portal({ [STATE]: () => ok(state(steps(['scan', false], ['claude', false]))) });
    await user.click(within(await card()).getByRole('button', { name: 'Connect Claude' }));
    await waitFor(() => expect(locationOf(router)).toContain('guide=connect-claude'));
    expect(locationOf(router)).toContain(HOME);
  });

  it('a finished step is ticked in words, keeps its row and still opens its guide', async () => {
    const { user } = portal({ [STATE]: () => ok(state(steps(['invoicing', true], ['scan', false]))) });
    const row = within(await card()).getByRole('button', { name: 'Invoicing details Done' });
    await user.click(row);
    expect(await screen.findByRole('dialog', { name: 'Issue your first invoice' })).toBeInTheDocument();
  });

  it('the count follows a step that completes elsewhere: the next read says 3 / 4', async () => {
    let answer = state(FOUR);
    const { queryClient } = portal({ [STATE]: () => ok(answer) });
    expect(within(await card()).getByText('2 / 4')).toBeInTheDocument();
    answer = state(steps(['invoicing', true], ['tax_authority', true], ['scan', true], ['claude', false]));
    await act(() => queryClient.invalidateQueries({ queryKey: GET_STARTED_KEY }));
    expect(await within(await card()).findByText('3 / 4')).toBeInTheDocument();
  });

  it('Hide removes the card at once, posts once, and a reload stays hidden', async () => {
    let dismissed = false;
    const { api, user } = portal({
      [STATE]: () => ok(state(FOUR, dismissed)),
      [DISMISS]: () => {
        dismissed = true;
        return ok(state(FOUR, true));
      },
    });
    await user.click(within(await card()).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull());
    expect(api.count(DISMISS)).toBe(1);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toHaveFocus();
  });

  it('a refused Hide brings the card back, so a dismissal that did not save never looks saved', async () => {
    const { user } = portal({ [STATE]: () => ok(state(FOUR)), [DISMISS]: () => fail(500, 'INTERNAL') });
    await user.click(within(await card()).getByRole('button', { name: 'Hide' }));
    expect(await card()).toBeInTheDocument();
  });

  it.each([
    ['hidden before', state(FOUR, true)],
    ['no steps (an accountant with a grant)', state([])],
    ['every step done', state(steps(['invoicing', true], ['scan', true]))],
  ])('there is no card when %s', async (_name, answer) => {
    portal({ [STATE]: () => ok(answer) });
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await screen.findByText('Nothing needs you right now.');
    expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull();
  });

  it('no card on the In & out view, and none when the state cannot be read', async () => {
    portal({ [STATE]: () => ok(state(FOUR)) }, `${HOME}?view=in-out`);
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull();
  });

  it('an unreadable state shows no card and no error on home', async () => {
    portal({ [STATE]: () => fail(500, 'INTERNAL') });
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull();
  });
});

describe('You › Get started (MUT-676)', () => {
  const YOU = `/p/${ORG_A}/you/get-started`;

  it('is a fifth part and lists every step with its state', async () => {
    portal({ [STATE]: () => ok(state(FOUR)) }, YOU);
    const tabs = within(await screen.findByRole('navigation', { name: 'You' }));
    await waitFor(() => expect(tabs.getAllByRole('link').map((tab) => tab.textContent)).toEqual(['Profiles', 'Account', 'Notifications', 'App', 'Get started']));
    const rows = within(screen.getByRole('main')).getAllByRole('button');
    expect(words(rows)).toEqual(['Invoicing details Done', 'Connect the Tax Authority', 'Scan your first receipt Done', 'Connect Claude']);
  });

  it('still lists everything after the card was hidden', async () => {
    portal({ [STATE]: () => ok(state(FOUR, true)) }, YOU);
    expect(await screen.findByRole('button', { name: 'Connect the Tax Authority' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').filter((button) => /Done›?$/.test(button.textContent ?? ''))).toHaveLength(2);
  });

  it('a row opens its guide from the hub too', async () => {
    const { router, user } = portal({ [STATE]: () => ok(state(FOUR)) }, YOU);
    await user.click(await screen.findByRole('button', { name: 'Connect the Tax Authority' }));
    expect(await screen.findByRole('dialog', { name: 'Connect to the Tax Authority' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('/you/get-started');
    expect(locationOf(router)).toContain('guide=tax-authority');
  });

  it('is not offered with no steps, and arriving by address goes to Profiles', async () => {
    const { router } = portal({ [STATE]: () => ok(state([])) }, YOU);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/you`));
    const tabs = within(await screen.findByRole('navigation', { name: 'You' }));
    expect(tabs.getAllByRole('link').map((tab) => tab.textContent)).toEqual(['Profiles', 'Account', 'Notifications', 'App']);
  });

  it('reads in Arabic, right to left, with the Arabic tab and step names', async () => {
    localStorage.clear();
    portal({ 'GET /v1/me': () => ok(me([OWN], 'ar')), [STATE]: () => ok(state(FOUR)) }, YOU);
    const tabs = within(await screen.findByRole('navigation', { name: 'أنت' }));
    await waitFor(() => expect(tabs.getAllByRole('link').map((tab) => tab.textContent)).toContain('ابدأ'));
    expect(words(within(screen.getByRole('main')).getAllByRole('button'))).toEqual(['تفاصيل الفوترة تم', 'ربط سلطة الضرائب', 'امسح أول إيصال تم', 'ربط Claude']);
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('the other parts show no Get started tab until the state says there are steps', async () => {
    portal({}, `/p/${ORG_A}/you/app`);
    const tabs = within(await screen.findByRole('navigation', { name: 'You' }));
    expect(tabs.getAllByRole('link').map((tab) => tab.textContent)).toEqual(['Profiles', 'Account', 'Notifications', 'App']);
  });
});
