import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import { resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { runAfterSave, runSaveConfirmed } from '../../components/SaveMoment/afterSaveSlot';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { resetLedgerOutbox } from '../momentLedger';
import { MOMENT_TIMING, useMomentStore } from '../momentStore';

/**
 * MUT-1248 (epic MUT-1222; ux.md F2, F3, F4; Basel's pick "Inside the pause") through the real portal, /v1 stubbed: the tip card
 * after a save, the grown notice on idle Home, and "Fewer like this" with its Undo. Which tip is the server's.
 */
vi.mock('../../../content/guides', () => ({ isGuideId: (id: string) => id === 'scan-receipts', loadGuide: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../../lib/analytics/posthogKey', () => ({ POSTHOG_KEY: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' }));
vi.mock('posthog-js', () => ({ default: { init: vi.fn(), capture: vi.fn(), opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn(), has_opted_out_capturing: vi.fn(() => true), reset: vi.fn() } }));

const TIP = { id: 'tip.scan', class: 'discovery', interrupting: true, source: { kind: 'prompt', key: 'feature.scan', scope: 'user' }, payload: { guideId: 'scan-receipts' } };
const TITLE = 'Keep the receipt with the expense';
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-06T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });
const withMoments = (): Me => ({ ...me([profile()]), user: { ...me([profile()]).user, features: ['moments'] } });

/** The tip is due in `slot` only: the other slot answers nothing, so the test decides which one draws. */
function portal(slot: 'after_save' | 'idle', locale: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, locale);
  const api = stubApi({
    'GET /v1/me': () => ok(withMoments()),
    'GET /v1/me/moments/next': (request: StubRequest) => ok(nextBody(request.url.searchParams.get('slot') === slot ? TIP : null)),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_A}`), api };
}
const slotCalls = (calls: StubRequest[], slot: string) => calls.filter((c) => c.url.pathname === '/v1/me/moments/next' && c.url.searchParams.get('slot') === slot);
const events = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events').flatMap((c) => (c.body as { events: Array<Record<string, unknown>> }).events);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const original = { ...MOMENT_TIMING };

/** A save that confirms and finishes Done, as the save confirmation drives it. */
async function saveConfirmed(api: { calls: StubRequest[] }) {
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  act(() => runSaveConfirmed({ kind: 'expense', profileId: ORG_A }));
  await waitFor(() => expect(slotCalls(api.calls, 'after_save')).toHaveLength(1));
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
afterEach(() => {
  Object.assign(MOMENT_TIMING, original);
  document.querySelectorAll('.drawer-overlay').forEach((node) => node.remove());
});

describe('the tip card after a save (AC4, ux.md F3)', () => {
  it('asks at the confirm, then draws a labelled region after main with the art, the copy and the three answers; focus stays put and it is no dialog', async () => {
    const { api } = portal('after_save');
    await saveConfirmed(api);
    const card = await screen.findByRole('region', { name: TITLE });
    expect(card.closest('[data-testid="tip-card"]')).not.toBeNull();
    expect(card.compareDocumentPosition(screen.getByRole('main')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(within(card).getByText('Scan reads the amount and date from a photo')).toBeInTheDocument();
    expect(card.querySelector('[data-scene="tip-scan"]')).not.toBeNull();
    for (const name of ['Show me how', 'Not now', 'Fewer like this', 'Close']) expect(within(card).getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card.contains(document.activeElement)).toBe(false);
    expect(slotCalls(api.calls, 'after_save')[0]!.url.searchParams.get('entry')).toBe('app');
  });

  it('is counted shown only after a second fully on screen, with the after_save slot', async () => {
    const { api } = portal('after_save');
    await saveConfirmed(api);
    await screen.findByRole('region', { name: TITLE });
    expect(events(api.calls)).toEqual([]);
    await waitFor(() => expect(events(api.calls)).toHaveLength(1));
    expect(events(api.calls)[0]).toMatchObject({ momentId: 'tip.scan', kind: 'shown', channel: 'portal', meta: { slot: 'after_save' } });
  });

  it('has no timer: it is still there long after it was shown', async () => {
    const { api } = portal('after_save');
    await saveConfirmed(api);
    await screen.findByRole('region', { name: TITLE });
    await wait(400);
    expect(screen.getByRole('region', { name: TITLE })).toBeInTheDocument();
  });

  it('Esc from inside closes it unanswered (ignored) and gives focus back to where it was; Esc elsewhere does nothing', async () => {
    const { api, user } = portal('after_save');
    const anchor = await screen.findByRole('link', { name: 'Home' });
    await saveConfirmed(api);
    const card = await screen.findByRole('region', { name: TITLE });
    anchor.focus();
    fireEvent.keyDown(anchor, { key: 'Escape' });
    expect(screen.getByRole('region', { name: TITLE })).toBeInTheDocument();
    await user.tab();
    const notNow = within(card).getAllByRole('button')[0]!;
    act(() => notNow.focus());
    expect(card.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(notNow, { key: 'Escape' });
    await waitFor(() => expect(events(api.calls).map((e) => e.answer ?? e.kind)).toEqual(['shown', 'ignored']));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
  });

  it('the ✕ closes it the same way', async () => {
    const { api, user } = portal('after_save');
    await saveConfirmed(api);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(events(api.calls).map((e) => e.answer ?? e.kind)).toEqual(['shown', 'ignored']));
  });

  it('Show me how opens the guide and answers accept; Not now answers stop', async () => {
    const first = portal('after_save');
    await saveConfirmed(first.api);
    await first.user.click(await screen.findByRole('button', { name: 'Show me how' }));
    await waitFor(() => expect(first.router.state.location.href).toContain('guide=scan-receipts'));
    await waitFor(() => expect(events(first.api.calls).at(-1)).toMatchObject({ answer: 'accept' }));
    first.unmount();
    useMomentStore.getState().reset();
    sessionStorage.clear();
    const second = portal('after_save');
    await saveConfirmed(second.api);
    await second.user.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(events(second.api.calls).at(-1)).toMatchObject({ answer: 'stop' }));
  });

  it('is hidden while a drawer is open and comes back when it closes', async () => {
    const { api } = portal('after_save');
    await saveConfirmed(api);
    await screen.findByRole('region', { name: TITLE });
    const drawer = document.createElement('div');
    drawer.className = 'drawer-overlay';
    act(() => void document.body.appendChild(drawer));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
    act(() => drawer.remove());
    expect(await screen.findByRole('region', { name: TITLE })).toBeInTheDocument();
  });

  it('draws nothing when the server has no tip for the slot', async () => {
    const api = stubApi({
      'GET /v1/me': () => ok(withMoments()),
      'GET /v1/me/moments/next': () => ok(nextBody(null)),
      ...emptyProfileRoutes(),
    });
    renderPortal(`/p/${ORG_A}`);
    await saveConfirmed(api);
    await wait(100);
    expect(screen.queryByRole('region', { name: TITLE })).toBeNull();
  });

  it('reads in Arabic, right to left, with the Arabic copy and Close', async () => {
    const { api } = portal('after_save', 'ar');
    await screen.findByRole('heading', { level: 1 });
    act(() => runSaveConfirmed({ kind: 'expense', profileId: ORG_A }));
    await waitFor(() => expect(slotCalls(api.calls, 'after_save')).toHaveLength(1));
    await wait(40);
    act(() => runAfterSave({ kind: 'expense', profileId: ORG_A }));
    const card = await screen.findByRole('region', { name: 'احفظ الإيصال مع المصروف' });
    expect(within(card).getByRole('button', { name: 'أقل من هذا النوع' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'إغلاق' })).toBeInTheDocument();
    expect(card.closest('[dir]')?.getAttribute('dir')).toBe('rtl');
    expect(card.querySelector('[data-scene-art="tip-scan-rtl"]')).not.toBeNull();
  });
});

describe('Fewer like this (AC3, ux.md F4)', () => {
  it('on the card: answers fewer_like_this, closes with no dialog, and offers Undo for a moment; Undo posts undo', async () => {
    const { api, user } = portal('after_save');
    await saveConfirmed(api);
    await user.click(await screen.findByRole('button', { name: 'Fewer like this' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(events(api.calls).map((e) => e.answer ?? e.kind)).toEqual(['shown', 'fewer_like_this']);
    expect(await screen.findByText('Fewer like this from now on')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ momentId: 'tip.scan', kind: 'answered', answer: 'undo', channel: 'portal' }));
  });

  it('on Home’s idle notice: the same, and the notice collapses away', async () => {
    const { api, user } = portal('idle');
    const notice = await screen.findByRole('region', { name: TITLE });
    expect(notice.closest('[data-testid="tip-notice"]')).not.toBeNull();
    expect(notice.querySelector('[data-scene="tip-scan"]')).not.toBeNull();
    expect(within(notice).queryByRole('button', { name: 'Close' })).toBeNull();
    await user.click(within(notice).getByRole('button', { name: 'Fewer like this' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
    expect(events(api.calls).map((e) => e.answer ?? e.kind)).toEqual(['shown', 'fewer_like_this']);
    expect(events(api.calls)[1]).toMatchObject({ meta: { slot: 'idle' } });
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('a failed save keeps the tip up and says so', async () => {
    const api = stubApi({
      'GET /v1/me': () => ok(withMoments()),
      'GET /v1/me/moments/next': (request: StubRequest) => ok(nextBody(request.url.searchParams.get('slot') === 'idle' ? TIP : null)),
      'POST /v1/me/moments/events': () => new Response('{}', { status: 500 }),
      ...emptyProfileRoutes(),
    });
    const { user } = renderPortal(`/p/${ORG_A}`);
    await user.click(await screen.findByRole('button', { name: 'Fewer like this' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: TITLE })).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events')).toBe(true);
  });
});

describe('leaving with the card up', () => {
  it('a route change after it was shown ends it as ignored', async () => {
    const { api, user } = portal('after_save');
    await saveConfirmed(api);
    await screen.findByRole('region', { name: TITLE });
    await waitFor(() => expect(events(api.calls)).toHaveLength(1));
    await user.click(screen.getByRole('link', { name: /^Settings/ }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ kind: 'answered', answer: 'ignored' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
  });

  it('a route change before the second is up is not_seen and spends nothing', async () => {
    Object.assign(MOMENT_TIMING, { shownMs: 5000 });
    const { api, user } = portal('after_save');
    await saveConfirmed(api);
    await screen.findByRole('region', { name: TITLE });
    await user.click(screen.getByRole('link', { name: /^Settings/ }));
    await waitFor(() => expect(events(api.calls).at(-1)).toMatchObject({ kind: 'suppressed', meta: { reason: 'not_seen' } }));
  });
});
