import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HostedLanguageProvider } from '../../i18n/HostedLanguageProvider';
import { WaysToLog } from '../WaysToLog';
import { GET_APP_URL, waysBeyondTyping } from '../waysRules';

/** MUT-1419: the three ways to log an expense and when each shows. */
describe('waysBeyondTyping', () => {
  it('offers the QR on a wide screen and the address where the feature is on', () => {
    expect(waysBeyondTyping({ wide: true, address: 'me@in.mtb3a.com' })).toEqual({ scan: true, email: true });
    expect(waysBeyondTyping({ wide: false, address: null })).toEqual({ scan: false, email: false });
    expect(waysBeyondTyping({ wide: true, address: null })).toEqual({ scan: true, email: false });
  });
});

describe('WaysToLog', () => {
  const draw = (facts: Parameters<typeof WaysToLog>[0]['facts'], onType = vi.fn()) => {
    render(
      <HostedLanguageProvider linkedLanguage="en">
        <WaysToLog onType={onType} facts={facts} />
      </HostedLanguageProvider>,
    );
    return onType;
  };

  it('always has Type it, and it continues into the form', async () => {
    const onType = draw({ wide: false, address: null });
    await userEvent.click(screen.getByTestId('way-type'));
    expect(onType).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('way-scan')).toBeNull();
    expect(screen.queryByTestId('way-email')).toBeNull();
  });

  it('draws the QR of the get-the-app page on a wide screen', () => {
    draw({ wide: true, address: null });
    const qr = screen.getByTestId('way-scan').querySelector('svg');
    expect(qr).not.toBeNull();
    expect(GET_APP_URL).toBe('https://mtb3a.com/get');
  });

  it('shows the person\'s own address with Copy where the feature is on', () => {
    draw({ wide: false, address: 'nour@receipts.mtb3a.com' });
    expect(screen.getByDisplayValue('nour@receipts.mtb3a.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });
});
