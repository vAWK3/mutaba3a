import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { AccountantClientWithStats } from '../../../api/client';
import { ClientWithoutReceipt } from '../ClientWithoutReceipt';

/** MUT-1652 (MUT-1650 D10, ADR-258): the accountant sees the client's Without receipt totals and %, and the Needs receipt count; no rows. */
afterEach(() => localStorage.clear());

const client = (over: Partial<AccountantClientWithStats>) => ({ withoutReceipt: null, needsReceiptCount: null, ...over }) as AccountantClientWithStats;

function renderDesk(c: AccountantClientWithStats) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  return render(
    <HostedLanguageProvider>
      <ClientWithoutReceipt client={c} categoryNames={new Map([['c-fuel', 'Fuel']])} />
    </HostedLanguageProvider>,
  );
}

describe('ClientWithoutReceipt', () => {
  it('shows each currency’s total with its category shares and the Needs receipt count', () => {
    renderDesk(
      client({
        needsReceiptCount: 5,
        withoutReceipt: [{ currency: 'ILS', totalMinor: '50000', total: '500.00', count: 3, categories: [{ categoryId: 'c-fuel', totalMinor: '40000', count: 2, share: 80 }, { categoryId: null, totalMinor: '10000', count: 1, share: 20 }] }],
      }),
    );
    const section = screen.getByTestId('client-without-receipt');
    expect(section).toHaveTextContent('Needs receipt · 5');
    expect(section).toHaveTextContent('₪500.00');
    expect(section).toHaveTextContent('Fuel');
    expect(section).toHaveTextContent('80%');
    expect(section).toHaveTextContent('No category');
    expect(section.querySelectorAll('li, tr')).toHaveLength(0);
  });

  it('shows nothing when there is nothing to say', () => {
    renderDesk(client({ needsReceiptCount: 0, withoutReceipt: [] }));
    expect(screen.queryByTestId('client-without-receipt')).toBeNull();
  });
});
