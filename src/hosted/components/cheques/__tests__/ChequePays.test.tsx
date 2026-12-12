import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ChequePays } from '../ChequePays';

/** MUT-1825: the Owed a reading suggested, shown under the cheques; Remove drops it; a paid one is not offered. */
const fetchMock = vi.fn();
const owed = (over: Record<string, unknown> = {}) => ({ id: 'r1', title: 'Logo design', number: 'CHG-2026-0001', outstanding: '4500.00', currency: 'ILS', status: 'DUE', ...over });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

function mount(onRemove = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <ChequePays profileId="org-1" receivableId="r1" onRemove={onRemove} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return onRemove;
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('ChequePays', () => {
  it('names the Owed with its open amount and Remove drops it', async () => {
    fetchMock.mockResolvedValue(json(owed()));
    const onRemove = mount();
    const line = await screen.findByTestId('cheque-pays');
    expect(line).toHaveTextContent('Pays');
    expect(line).toHaveTextContent('Logo design');
    expect(line).toHaveTextContent('4,500');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalled();
  });

  it('shows nothing for an Owed that is already paid', async () => {
    fetchMock.mockResolvedValue(json(owed({ status: 'PAID', outstanding: '0.00' })));
    mount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId('cheque-pays')).toBeNull();
  });
});
