import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, me as baseMe, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import type { Me } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-846: a shared profile whose creator's plan is ending shows one butter line with the day; otherwise nothing. */
function portal(coverageEnding?: { reason: 'closing' | 'cancelling' | 'lapsing'; endsAt: string }) {
  const profiles = [profile({ id: ORG_B, name: 'Studio', owned: true, type: 'BUSINESS', ...(coverageEnding ? { coverageEnding } : {}) } as never)];
  const body: Me = baseMe(profiles, 'en');
  stubApi({ 'GET /v1/me': () => ok(body), ...emptyProfileRoutes() });
  return renderPortal(`/p/${ORG_B}`);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
});

describe('CoverageEndingLine', () => {
  it('names the day and why, in butter, and counts the view once', async () => {
    portal({ reason: 'cancelling', endsAt: '2027-03-31T00:00:00.000Z' });
    const line = await screen.findByTestId('coverage-ending-line');
    expect(line).toHaveTextContent(/ends on .*created it cancelled$/);
    expect(line).toHaveAttribute('data-tone', 'butter');
    expect(trackPortal).toHaveBeenCalledWith('coverage_ending_viewed', { reason: 'cancelling' });
  });

  it('shows nothing while the creator’s plan continues', async () => {
    portal();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByTestId('coverage-ending-line')).not.toBeInTheDocument();
  });
});
