import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { WithholdingCard } from '../WithholdingCard';

/** MUT-1322 (ADR-705): Reports lists the withholding tax per client over the period; nothing when none was withheld. */
const strip = (text: string | null | undefined) => (text ?? '').replace(/[⁦-⁩]/g, '');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

function show(rows: unknown[], totals?: unknown[]) {
  const seen: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://portal.test');
    seen.push(url);
    return json({ from: '2026-01-01', to: '2026-12-31', rows, ...(totals ? { totals } : {}) });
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
  // Hebrew is built behind this flag (ADR-354); without it the portal shows Arabic.
  vi.stubEnv('VITE_HEBREW_UI', 'true');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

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

  it('MUT-2763: the year’s total per currency on top, and each client opens to its payments', async () => {
    const item = (paymentId: string, amount: string, withheld: string) => ({ paymentId, number: paymentId, receivedOn: '2026-11-05', method: 'BANK', amount, withheld });
    show(
      [
        { customerId: 'c1', customerName: 'Nour Design', currency: 'ILS', withheld: '600.00', settled: '12000.00', payments: 2, items: [item('p1', '10000.00', '500.00'), item('p2', '2000.00', '100.00')] },
        { customerId: 'c1', customerName: 'Nour Design', currency: 'USD', withheld: '50.00', settled: '1000.00', payments: 1, items: [item('p3', '1000.00', '50.00')] },
      ],
      [{ currency: 'ILS', withheld: '600.00', settled: '12000.00' }, { currency: 'USD', withheld: '50.00', settled: '1000.00' }],
    );
    expect(strip((await screen.findByTestId('withholding-totals')).textContent)).toBe('₪600.00$50.00');
    expect(screen.getByText('2 payments')).toBeTruthy();
    expect(screen.getByText('1 payment')).toBeTruthy();
    const payments = screen.getAllByTestId('withholding-payments')[0]!.querySelectorAll('li');
    expect([...payments].map((li) => strip(li.textContent))).toEqual([expect.stringMatching(/^₪10,000\.00Bank transfer · .*₪500\.00$/), expect.stringMatching(/^₪2,000\.00Bank transfer · .*₪100\.00$/)]);
  });

  it.each([['en', 'No payments'], ['ar', 'لا دفعات'], ['he', 'אין תשלומים']])('a row with no payment behind it says so (%s)', async (language, words) => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    show([{ customerId: 'c1', customerName: 'Nour Design', currency: 'ILS', withheld: '50.00', settled: '0.00', payments: 0, items: [] }]);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it('nothing withheld: no card', async () => {
    const { seen, view } = show([]);
    await vi.waitFor(() => expect(seen.length).toBe(1));
    expect(view.container.innerHTML).toBe('');
  });
});
