import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LapseNotice } from '../../data/trialPrompt';
import { useRefusalText } from '../pausedRefusal';

const state = vi.hoisted(() => ({ notice: null as unknown }));
vi.mock('../../session/me', () => ({ useMeOrNull: () => ({}), useOptionalProfile: () => ({}) }));
vi.mock('../../data/trialPrompt', () => ({ lapseNoticeOf: () => state.notice }));
vi.mock('../../data/billingView', () => ({ paymentsClosedOf: () => false }));
vi.mock('../../data/billingQueries', () => ({ billingQuery: { queryKey: ['billing'] } }));
vi.mock('../../../lib/i18n/core', () => ({ useT: () => (key: string) => key, useLanguage: () => ({ language: 'en' }) }));

/** What a form says when the server refuses a save, with payments open. */
describe('useRefusalText', () => {
  const client = new QueryClient();
  const text = (notice: Partial<LapseNotice>) => {
    state.notice = notice;
    const { result } = renderHook(() => useRefusalText(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    return result.current('hosted.billing.gate.refused');
  };
  beforeEach(() => client.setQueryData(['billing'], {}));

  it('never tells anyone to subscribe while the bill is open (MUT-2813)', () => {
    expect(text({ kind: 'read-only', onBill: true })).toBe('hosted.billing.gate.drawerNote');
  });
  it('still does for a plan that ended', () => {
    expect(text({ kind: 'read-only' })).toBe('hosted.billing.gate.refused');
  });
});
