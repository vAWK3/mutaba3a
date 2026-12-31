import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CurrencyChoicePrompt } from '../CurrencyChoicePrompt';

/** MUT-2773: who is asked, what Save sends, and Later. */
const mutate = vi.fn();
let country: string | null = 'PS';
let currencies: string[] = [];
vi.mock('../../../lib/i18n/core', () => ({ useT: () => (key: string) => key }));
vi.mock('../../data/useOnline', () => ({ useOnline: () => true }));
vi.mock('../../data/profileQueries', () => ({ useUpdateProfile: () => ({ mutate, isPending: false }) }));
vi.mock('../../session/me', () => ({
  useMe: () => ({ user: { features: ['core_invoicing'] }, countryLayers: [{ country: 'IL' }] }),
  useWriteGate: () => ({ writable: true }),
  useOptionalProfile: () => ({ id: 'p1', owned: true, type: 'BUSINESS', business: true, version: 3, defaultCurrency: 'ILS', currencies, jurisdiction: { country } }),
}));

describe('CurrencyChoicePrompt', () => {
  beforeEach(() => {
    country = 'PS';
    currencies = [];
    mutate.mockReset();
    window.localStorage.clear();
  });

  it('sends the chosen default and the others', async () => {
    const user = userEvent.setup();
    render(<CurrencyChoicePrompt />);
    await user.selectOptions(screen.getByRole('combobox'), 'JOD');
    await user.click(screen.getByRole('button', { name: 'USD' }));
    await user.click(screen.getByRole('button', { name: 'common.save' }));
    expect(mutate.mock.calls[0]?.[0]).toEqual({ body: { defaultCurrency: 'JOD', currencies: ['JOD', 'USD'] }, version: 3 });
  });

  it('asks nothing in Israel, or once answered', () => {
    country = 'IL';
    const israel = render(<CurrencyChoicePrompt />);
    expect(israel.container).toBeEmptyDOMElement();
    country = 'PS';
    currencies = ['ILS'];
    expect(render(<CurrencyChoicePrompt />).container).toBeEmptyDOMElement();
  });

  it('Later keeps it away', async () => {
    const user = userEvent.setup();
    const first = render(<CurrencyChoicePrompt />);
    await user.click(screen.getByRole('button', { name: 'hosted.taxIdentity.later' }));
    expect(first.container).toBeEmptyDOMElement();
    expect(render(<CurrencyChoicePrompt />).container).toBeEmptyDOMElement();
  });
});
