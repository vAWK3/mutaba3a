import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, me as baseMe, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import type { Me } from '../../api/client';
import { resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MOMENT_TIMING, useMomentStore } from '../momentStore';

/**
 * MUT-1647 (PT6, PT11): the AI reading ask over Home through the real portal, /v1 stubbed. Which approach is due is the
 * server's (receipt-ai-ask.ts); this is how the portal draws the start screen and the Home drawer and what it writes back.
 */
const AGREED = { id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes', answeredAt: '2026-12-04T09:00:00.000Z' }, ask: false };
const NEVER = { ...AGREED, answer: null, ask: true };
const receiptAi = (ask: 'start' | 'home', missedCount = 0) => ({ on: false, available: true, offer: false, ask, missedCount, cap: { used: 0, limit: 3, level: 'ok', resetsOn: '2026-12-20', window: 'week' } });
const momentOf = (id: string) => ({ id, class: 'consent', interrupting: true, source: { kind: 'prompt', key: 'receiptAi', scope: 'user' }, payload: {} });
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-21T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });

function portal(ask: 'start' | 'home', options: { missedCount?: number; agreed?: boolean; language?: 'en' | 'ar' } = {}) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, options.language ?? 'en');
  const base = baseMe([profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL' })], options.language ?? 'en');
  const body = { ...base, billingStanding: 'open', user: { ...base.user, features: ['moments'] }, consents: [options.agreed === false ? NEVER : AGREED], receiptAi: receiptAi(ask, options.missedCount) } as unknown as Me;
  const api = stubApi({
    'GET /v1/me': () => ok(body),
    'GET /v1/me/moments/next': () => ok(nextBody(momentOf(ask === 'start' ? 'ask.receipt_ai_start' : 'ask.receipt_ai_home'))),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
    'GET /v1/me/prompts/next': () => ok({ prompt: null }),
    'PUT /v1/me/consents/receipt_ai': () => ok(AGREED),
    'PUT /v1/me/receipt-ai': () => ok({ ...receiptAi(ask), on: true, ask: null }),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_B}`), api };
}
const events = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events').flatMap((c) => (c.body as { events: Array<Record<string, unknown>> }).events);
const original = { ...MOMENT_TIMING };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetPortalUsageForTests();
  useMomentStore.getState().reset();
  Object.assign(MOMENT_TIMING, { idleMs: 20, shownMs: 40 });
});
afterEach(() => Object.assign(MOMENT_TIMING, original));

describe('the AI reading ask over Home (MUT-1647)', () => {
  it('PT6: the start screen is the agreement itself, with nothing before its title; Agree turns reading on from the prompt (start)', async () => {
    const { api, user } = portal('start', { agreed: false });
    const ask = await screen.findByRole('complementary', { name: 'Read receipts with AI?' });
    expect(ask.querySelector('.hp-consent-lead')).toBeNull();
    await user.click(within(ask).getByRole('button', { name: 'Agree and turn on' }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname === '/v1/me/receipt-ai')?.body).toEqual({ on: true, at: 'prompt', approach: 'start' }));
    expect(api.calls.find((c) => c.url.pathname === '/v1/me/consents/receipt_ai')?.body).toMatchObject({ choice: 'yes', source: 'prompt' });
    await waitFor(() => expect(events(api.calls).some((e) => e.momentId === 'ask.receipt_ai_start' && e.kind === 'answered' && e.answer === 'accept')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull());
  });

  it('PT6: Not now on the start screen is the ledger’s later on that moment; nothing is agreed', async () => {
    const { api, user } = portal('start');
    const ask = await screen.findByRole('complementary', { name: 'Read receipts with AI?' });
    await user.click(within(ask).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(events(api.calls).some((e) => e.momentId === 'ask.receipt_ai_start' && e.answer === 'later')).toBe(true));
    expect(api.calls.some((c) => c.url.pathname === '/v1/me/receipt-ai')).toBe(false);
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull());
  });

  it('PT11: the Home drawer leads with the person’s count above the title, in Arabic', async () => {
    portal('home', { missedCount: 3, language: 'ar' });
    const ask = await screen.findByRole('complementary', { name: 'قراءة الإيصالات بالذكاء الاصطناعي؟' });
    expect(ask.querySelector('.hp-consent-lead')).toHaveTextContent('3 مستندات بخانات ناقصة في آخر 30 يومًا');
  });

  it('PT11: no count line at 0', async () => {
    portal('home', { missedCount: 0 });
    const ask = await screen.findByRole('complementary', { name: 'Read receipts with AI?' });
    expect(ask.querySelector('.hp-consent-lead')).toBeNull();
  });
});
