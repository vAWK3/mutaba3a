import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { WithholdingCard } from '../WithholdingCard';

/** MUT-1322 (ADR-705): Reports lists the withholding tax per client over the period; nothing when none was withheld. */
const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

function show(rows: unknown[]) {
  const seen: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://portal.test');
    seen.push(url);
    return json({ from: '2026-01-01', to: '2026-12-31', rows });
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <WithholdingCard profileId="p1" range={{ from: '2026-01-01', to: '2026-12-31' }} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { seen, view };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('WithholdingCard (MUT-1322)', () => {
  it('one row per client with what was withheld, for the page’s range', async () => {
    const { seen } = show([
      { customerId: 'c1', customerName: 'Nour Design', currency: 'ILS', withheld: '600.00', settled: '12000.00', payments: 2 },
      { customerId: null, customerName: null, currency: 'ILS', withheld: '50.00', settled: '1000.00', payments: 1 },
    ]);
    expect(await screen.findByRole('heading', { name: 'Withholding tax' })).toBeTruthy();
    const rows = screen.getAllByTestId('withholding-row').map((r) => strip(r.textContent));
    expect(rows).toEqual(['Nour Design₪600.00', 'No client₪50.00']);
    expect(seen[0]!.pathname).toBe('/v1/summaries/withholding');
    expect(seen[0]!.searchParams.get('from')).toBe('2026-01-01');
  });

  it('nothing withheld: no card', async () => {
    const { seen, view } = show([]);
    await vi.waitFor(() => expect(seen.length).toBe(1));
    expect(view.container.innerHTML).toBe('');
  });
});
