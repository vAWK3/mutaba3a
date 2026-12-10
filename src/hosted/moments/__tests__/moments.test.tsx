import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import { resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { TAB_MOMENT_KEY } from '../momentSession';
import { MOMENT_TIMING, useMomentStore } from '../momentStore';

/**
 * MUT-1226 (ADR-443) through the real portal, /v1 stubbed: the arbiter's client. Which moment is the server's
 * (routes-moments-mut1224.test.ts); this is when the portal asks, what it names, how it draws and what it writes back.
 */
vi.mock('../../../content/guides', () => ({ isGuideId: (id: string) => id === 'scan-receipts', loadGuide: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../../lib/analytics/posthogKey', () => ({ POSTHOG_KEY: 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' }));
vi.mock('posthog-js', () => ({ default: { init: vi.fn(), capture: vi.fn(), opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn(), has_opted_out_capturing: vi.fn(() => true), reset: vi.fn() } }));

const TIP = { id: 'tip.scan', class: 'discovery', interrupting: true, source: { kind: 'prompt', key: 'feature.scan', scope: 'user' }, payload: { guideId: 'scan-receipts' } };
const CONSENT = { id: 'consent.usage_analytics', class: 'consent', interrupting: true, source: { kind: 'consent', consentId: 'usage_analytics' }, payload: {} };
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-06T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });

const withMoments = (on = true): Me => ({ ...me([profile()]), user: { ...me([profile()]).user, features: on ? ['moments'] : [] } });
const TIP_TITLE = 'Keep the receipt with the expense';

function portal(options: { moment?: unknown; features?: boolean; path?: string; consents?: Me['consents'] } = {}) {
  const body = withMoments(options.features ?? true);
  if (options.consents) body.consents = options.consents;
  const api = stubApi({
    'GET /v1/me': () => ok(body),
    'GET /v1/me/moments/next': () => ok(nextBody(options.moment ?? null)),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
    'GET /v1/me/prompts/next': () => ok({ prompt: null }),
    'POST /v1/me/prompts/feature.scan/answer': () => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: null, due: false }),
    'PUT /v1/me/consents/usage_analytics': () => ok({ id: 'usage_analytics', version: 2, answer: { version: 2, choice: 'no', answeredAt: '2026-12-05T09:00:00.000Z' }, ask: false }),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(options.path ?? `/p/${ORG_A}`), api };
}
const nexts = (calls: StubRequest[]) => calls.filter((c) => c.url.pathname === '/v1/me/moments/next');
const events = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events').flatMap((c) => (c.body as { events: Array<Record<string, unknown>> }).events);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const original = { ...MOMENT_TIMING };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  resetPortalUsageForTests();
  useMomentStore.getState().reset();
  Object.assign(MOMENT_TIMING, { idleMs: 20, shownMs: 40 });
});
afterEach(() => {
  Object.assign(MOMENT_TIMING, original);
  vi.unstubAllGlobals();
});

describe('the arbiter on Home (MUT-1226)', () => {
  it('asks once Home has sat still, for the portal and the idle slot, naming what this page cannot draw', async () => {
    const { api } = portal({ moment: TIP });
    expect(await screen.findByRole('region', { name: TIP_TITLE })).toBeInTheDocument();
    const first = nexts(api.calls)[0]!;
    expect(first.url.searchParams.get('surface')).toBe('portal');
    expect(first.url.searchParams.get('slot')).toBe('idle');
    expect(first.url.searchParams.get('entry')).toBe('app');
    const exclude = first.url.searchParams.get('exclude')!.split(',');
    expect(exclude).toContain('accountant.message');
    expect(exclude).toContain('consent.usage_analytics');
    expect(exclude).not.toContain('tip.scan');
    expect(api.count('GET /v1/me/prompts/next')).toBe(0);
  });

  it('draws the tip exactly as it always was, and counts it shown only after a second on screen', async () => {
    const { api } = portal({ moment: TIP });
    const banner = await screen.findByRole('region', { name: TIP_TITLE });
    expect(within(banner).getByRole('button', { name: 'Show me how' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(events(api.calls)).toEqual([]);
    await waitFor(() => expect(events(api.calls)).toHaveLength(1));
    expect(events(api.calls)[0]).toMatchObject({ momentId: 'tip.scan', kind: 'shown', channel: 'portal', meta: { slot: 'idle' } });
    expect(sessionStorage.getItem(TAB_MOMENT_KEY)).not.toBeNull();
  });

  it('Not now answers through the moments events (the server applies it to the ask), not the old route', async () => {
    const { user, api } = portal({ moment: TIP });
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: TIP_TITLE })).toBeNull();
    await waitFor(() => expect(events(api.calls).map((e) => e.kind)).toEqual(['shown', 'answered']));
    expect(events(api.calls)[1]).toMatchObject({ momentId: 'tip.scan', answer: 'stop', channel: 'portal' });
    expect(api.count('POST /v1/me/prompts/feature.scan/answer')).toBe(0);
  });

  it('AC1: a tab that already showed a moment asks for nothing and draws nothing', async () => {
    sessionStorage.setItem(TAB_MOMENT_KEY, JSON.stringify({ id: 'ask.passkey', at: '2026-12-05T08:00:00.000Z' }));
    const { api } = portal({ moment: TIP });
    await screen.findByRole('link', { name: /^Settings/ });
    await wait(150);
    expect(nexts(api.calls)).toHaveLength(0);
    expect(screen.queryByRole('region', { name: TIP_TITLE })).toBeNull();
  });

  it('AC1: after one moment is answered, a second due one waits for the next tab', async () => {
    const { user, api } = portal({ moment: TIP });
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await wait(150);
    expect(nexts(api.calls)).toHaveLength(1);
  });

  it('AC2: a deep-linked page is never asked about, and Home after leaving it is', async () => {
    const { user, api } = portal({ moment: TIP, path: `/p/${ORG_A}/payments` });
    await screen.findByRole('navigation', { name: 'Sections' });
    await wait(150);
    expect(nexts(api.calls)).toHaveLength(0);
    await user.click(screen.getByRole('link', { name: 'Home' }));
    expect(await screen.findByRole('region', { name: TIP_TITLE })).toBeInTheDocument();
    expect(nexts(api.calls)).toHaveLength(1);
    expect(nexts(api.calls)[0]!.url.searchParams.get('entry')).toBe('app');
  });

  it('draws the usage ask as its moment, and its answer is the consent route’s alone', async () => {
    const consents = [{ id: 'usage_analytics', version: 2, answer: null, ask: true }] as Me['consents'];
    const { user, api } = portal({ moment: CONSENT, consents });
    const ask = await screen.findByRole('complementary', { name: 'Share usage counts?' });
    await user.click(within(ask).getByRole('button', { name: "Don't share" }));
    await waitFor(() => expect(api.count('PUT /v1/me/consents/usage_analytics')).toBe(1));
    expect(screen.queryByRole('complementary', { name: 'Share usage counts?' })).toBeNull();
    expect(events(api.calls)).toEqual([]);
    await waitFor(() => expect(sessionStorage.getItem(TAB_MOMENT_KEY)).toContain('consent.usage_analytics'));
  });

  it('draws nothing the arbiter did not choose: the usage ask waits when the server picks something else', async () => {
    const consents = [{ id: 'usage_analytics', version: 2, answer: null, ask: true }] as Me['consents'];
    portal({ moment: TIP, consents });
    expect(await screen.findByRole('region', { name: TIP_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Share usage counts?' })).toBeNull();
  });

  it('an unreachable arbiter shows nothing and breaks nothing', async () => {
    stubApi({
      'GET /v1/me': () => ok(withMoments()),
      'GET /v1/me/moments/next': () => new Response('{}', { status: 500 }),
      ...emptyProfileRoutes(),
    });
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
    await wait(100);
    expect(screen.queryByRole('region', { name: TIP_TITLE })).toBeNull();
  });
});

describe('AC6: with features.moments off the portal behaves exactly as before', () => {
  it('never asks the arbiter, never writes the ledger, and the tip comes from the old route', async () => {
    const api = stubApi({
      'GET /v1/me': () => ok(withMoments(false)),
      'GET /v1/me/prompts/next': () => ok({ prompt: { id: 'scan', key: 'feature.scan', guideId: null } }),
      'POST /v1/me/prompts/feature.scan/answer': () => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: null, due: false }),
      ...emptyProfileRoutes(),
    });
    const { user } = renderPortal(`/p/${ORG_A}`);
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(api.count('POST /v1/me/prompts/feature.scan/answer')).toBe(1));
    await wait(100);
    expect(nexts(api.calls)).toHaveLength(0);
    expect(events(api.calls)).toEqual([]);
    expect(sessionStorage.getItem(TAB_MOMENT_KEY)).toBeNull();
  });

  it('the usage ask shows on the first Home visit with no arbiter, as MUT-1115 drew it', async () => {
    const consents = [{ id: 'usage_analytics', version: 2, answer: null, ask: true }] as Me['consents'];
    const { api } = portal({ features: false, consents });
    expect(await screen.findByRole('complementary', { name: 'Share usage counts?' })).toBeInTheDocument();
    expect(nexts(api.calls)).toHaveLength(0);
  });
});
