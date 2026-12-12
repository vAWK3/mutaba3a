import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { BucketRow } from '../documentFirst/BucketRow';

/** MUT-1652 (MUT-1650 D7, option A): the Without receipt row: name, count, one total per currency, opens the drawer. */
afterEach(() => localStorage.clear());

describe('BucketRow', () => {
  function renderRow(language: 'en' | 'ar', onOpen = vi.fn()) {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    render(
      <HostedLanguageProvider>
        <BucketRow
          kind="expense"
          label={language === 'en' ? 'Without receipt' : 'بلا إيصال'}
          countText="23 expenses"
          currencies={[
            { currency: 'ILS', totalMinor: '124000', total: '1240.00', count: 19, categories: [] },
            { currency: 'USD', totalMinor: '8000', total: '80.00', count: 4, categories: [] },
          ]}
          onOpen={onOpen}
        />
      </HostedLanguageProvider>,
    );
    return onOpen;
  }

  it('shows each currency’s own total, never one sum, and opens on press', async () => {
    const onOpen = renderRow('en');
    const row = screen.getByTestId('bucket-row-expense');
    expect(row).toHaveTextContent('Without receipt');
    expect(row).toHaveTextContent('23 expenses');
    expect(row.textContent).toMatch(/1,240\.00/);
    expect(row.textContent).toMatch(/80\.00/);
    await userEvent.setup().click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('is a button with an empty dashed thumbnail, in Arabic too', () => {
    renderRow('ar');
    const row = screen.getByRole('button', { name: /بلا إيصال/ });
    expect(row.querySelector('.hp-bucket-thumb')).not.toBeNull();
    expect(row.querySelector('.hp-bucket-chevron')).not.toBeNull();
  });
});
