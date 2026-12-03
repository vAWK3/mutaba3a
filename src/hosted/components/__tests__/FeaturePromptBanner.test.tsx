import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import { trackPrompt } from '../../analytics/portalAnalytics';

/**
 * MUT-611 (ADR-384): the feature prompt banner on Home through the real portal, /v1 stubbed. Whether and which is the
 * server's (routes-prompts-next-mut611.test.ts); this is what the portal draws and answers. The guide registry is replaced
 * by one id so Show me how has a guide to open.
 */
vi.mock('../../../content/guides', () => ({ isGuideId: (id: string) => id === 'scan-receipts', loadGuide: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPrompt: vi.fn() }));

type Next = { prompt: { id: string; key: string; guideId: string | null } | null };
const SCAN: Next = { prompt: { id: 'scan', key: 'feature.scan', guideId: null } };
const SCAN_WITH_GUIDE: Next = { prompt: { id: 'scan', key: 'feature.scan', guideId: 'scan-receipts' } };

beforeEach(() => vi.mocked(trackPrompt).mockReset());

function portal(next: Next | 'fail', locale: 'en' | 'ar' = 'en') {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()], locale)),
    'GET /v1/me/prompts/next': () => (next === 'fail' ? new Response('{}', { status: 500 }) : ok(next)),
    'POST /v1/me/prompts/feature.scan/answer': (request: StubRequest) => ok({ timesShown: 1, hiddenUntil: null, lastAnswer: request.body.answer, stoppedAt: new Date().toISOString(), due: false }),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_A}`), api };
}
const answers = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/prompts/feature.scan/answer');

describe('the feature prompt banner on Home (MUT-611)', () => {
  it('asks for the portal surface and shows the deck title with Not now; no Show me how without a guide', async () => {
    const { api } = portal(SCAN);
    expect(await screen.findByRole('region', { name: 'Keep the receipt with the expense' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show me how' })).toBeNull();
    expect(screen.queryByText('Scan reads the amount and date from a photo')).toBeNull();
    expect(api.calls.find((c) => c.url.pathname === '/v1/me/prompts/next')?.url.search).toBe('?surface=portal');
    expect(trackPrompt).toHaveBeenCalledWith('prompt_shown', 'scan');
  });

  it('reads in Arabic from the deck', async () => {
    portal(SCAN, 'ar');
    expect(await screen.findByRole('region', { name: 'احفظ الإيصال مع المصروف' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ليس الآن' })).toBeInTheDocument();
  });

  it('Not now removes it at once and answers stop', async () => {
    const { user, api } = portal(SCAN);
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Keep the receipt with the expense' })).toBeNull();
    await waitFor(() => expect(answers(api.calls)).toHaveLength(1));
    expect(answers(api.calls)[0]!.body).toEqual({ answer: 'stop' });
    expect(trackPrompt).toHaveBeenCalledWith('prompt_answered', 'scan', 'not_now');
  });

  it('Show me how opens the guide and answers accept, when the server named a guide that exists', async () => {
    const { user, api, router } = portal(SCAN_WITH_GUIDE);
    await user.click(await screen.findByRole('button', { name: 'Show me how' }));
    await waitFor(() => expect(locationOf(router)).toContain('guide=scan-receipts'));
    await waitFor(() => expect(answers(api.calls)).toHaveLength(1));
    expect(answers(api.calls)[0]!.body).toEqual({ answer: 'accept' });
    expect(trackPrompt).toHaveBeenCalledWith('prompt_answered', 'scan', 'show_me');
    expect(screen.queryByRole('region', { name: 'Keep the receipt with the expense' })).toBeNull();
  });

  it('a guide the portal does not have gives no Show me how', async () => {
    portal({ prompt: { id: 'scan', key: 'feature.scan', guideId: 'not-a-guide' } });
    await screen.findByRole('button', { name: 'Not now' });
    expect(screen.queryByRole('button', { name: 'Show me how' })).toBeNull();
  });

  it('shows nothing when the server has no prompt or the read fails', async () => {
    for (const next of [{ prompt: null }, 'fail'] as const) {
      const { unmount } = portal(next);
      expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
      unmount();
    }
  });
});
