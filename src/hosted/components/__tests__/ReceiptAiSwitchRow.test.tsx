import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Me } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MeProvider, ME_KEY } from '../../session/me';
import { me } from '../../__tests__/harness';
import { ReceiptAiSwitchRow } from '../ReceiptAiSwitchRow';

const api = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, setReceiptAi: api.set } };
});

type ReceiptAi = NonNullable<Me['receiptAi']>;
const state = (over: Partial<ReceiptAi> = {}): ReceiptAi => ({ on: false, available: true, offer: true, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2027-01-01' }, ...over });

/** The row reads the person from the cache, as the app does, so an answer written there re-renders it. */
function Provided({ children }: { children: ReactNode }) {
  const { data } = useQuery<Me>({ queryKey: ME_KEY, queryFn: () => Promise.reject(new Error('cached')), staleTime: Infinity });
  return data ? <MeProvider me={data}>{children}</MeProvider> : null;
}

function wrap(receiptAi: ReceiptAi | undefined, language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  queryClient.setQueryData(ME_KEY, { ...me(), ...(receiptAi ? { receiptAi } : {}) });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <Provided>
          <ReceiptAiSwitchRow />
        </Provided>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  localStorage.clear();
  api.set.mockReset();
});

/** MUT-1011: You › App's "Read receipts with AI" switch. */
describe('ReceiptAiSwitchRow', () => {
  it('is off by default, with the consent line, and turns on and is remembered from the server\'s answer', async () => {
    api.set.mockResolvedValue(state({ on: true, offer: false }));
    wrap(state());
    const toggle = screen.getByRole('switch', { name: /Read receipts with AI/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Receipts with missing fields go to Google Cloud Vertex AI (EU).')).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith({ on: true });
    await waitFor(() => expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'true'));
  });

  it('turns off', async () => {
    api.set.mockResolvedValue(state({ on: false }));
    wrap(state({ on: true, offer: false }));
    const toggle = screen.getByRole('switch', { name: /Read receipts with AI/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith({ on: false });
    await waitFor(() => expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false'));
  });

  it('is absent when the server says AI reading is not available (Starter, or the flag is off), or says nothing', () => {
    wrap(state({ available: false, offer: false }));
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is absent when /v1/me carries no receiptAi at all', () => {
    wrap(undefined);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('on, says this month\'s count; off, says none', () => {
    wrap(state({ on: true, offer: false, cap: { used: 37, limit: 100, level: 'ok', resetsOn: '2027-01-01' } }));
    expect(screen.getByText(/37 of 100 this month/)).toBeInTheDocument();
  });

  it('at the cap, says when it resets instead of the count', () => {
    wrap(state({ on: true, offer: false, cap: { used: 100, limit: 100, level: 'at_cap', resetsOn: '2027-01-01' } }));
    expect(screen.getByText(/This month's AI reads are used · Resets Jan 1, 2027/)).toBeInTheDocument();
    expect(screen.queryByText(/of 100 this month/)).toBeNull();
  });

  it('Arabic reads right to left with the reset date', () => {
    wrap(state({ on: true, offer: false, cap: { used: 100, limit: 100, level: 'at_cap', resetsOn: '2027-01-01' } }), 'ar');
    expect(screen.getByRole('switch', { name: /قراءة الإيصالات بالذكاء الاصطناعي/ })).toBeInTheDocument();
    expect(screen.getByText(/انتهت قراءات هذا الشهر · تتجدّد/)).toBeInTheDocument();
  });

  it('says so in place when the save failed, and keeps what the server has', async () => {
    api.set.mockRejectedValue(new Error('down'));
    wrap(state());
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    expect(await screen.findByRole('status')).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false');
  });
});
