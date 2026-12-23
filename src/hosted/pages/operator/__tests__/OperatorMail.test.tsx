import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { Me, OperatorMailList } from '../../../api/client';
import { me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2052 (epic MUT-2048): Operator › Mail: one row per campaign mail and issue, with its counts. */
const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};
const row = (over: Partial<OperatorMailList['campaigns'][number]> = {}) => ({ mail: 'product-news', campaign: '2026-12', sent: 40, bounced: 1, clicked: 9, converted: 0, optedOut: 2, lastSentAt: '2026-12-20T12:00:00.000Z', ...over });

function portal(data: OperatorMailList) {
  stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/mail': () => ok(data),
  });
  return renderPortal('/operator/mail');
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('Operator › Mail (MUT-2052)', () => {
  it('has its own tab and shows each campaign’s counts under their headings', async () => {
    portal({ enabled: true, campaigns: [row({ mail: 'weekly-guide', campaign: '2026-W52', sent: 12, clicked: 5, converted: 3 }), row()] });
    const guide = (await screen.findByRole('rowheader', { name: 'Weekly guide' })).closest('tr')!;
    expect(screen.getByRole('link', { name: 'Mail' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mail', 'Issue', 'Sent', 'Bounced', 'Clicked', 'Used the feature', 'Unsubscribed']);
    expect(within(guide).getAllByRole('cell').map((c) => c.textContent)).toEqual(['2026-W52', '12', '1', '5', '3', '2']);
    const news = screen.getByRole('rowheader', { name: 'Product news' }).closest('tr')!;
    expect(within(news).getAllByRole('cell').map((c) => c.textContent)).toEqual(['2026-12', '40', '1', '9', '0', '2']);
    expect(screen.queryByText('Tracking is off')).toBeNull();
  });

  it('says when tracking is off, and when nothing was sent', async () => {
    portal({ enabled: false, campaigns: [] });
    expect(await screen.findByText('No mail sent')).toBeInTheDocument();
    expect(screen.getByText('Tracking is off')).toBeInTheDocument();
  });
});
