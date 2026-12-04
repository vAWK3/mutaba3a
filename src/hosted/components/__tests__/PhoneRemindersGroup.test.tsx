import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { PhoneRemindersGroup } from '../PhoneRemindersGroup';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), checkin: vi.fn() }));
const mode = vi.hoisted(() => ({ local: false }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, reminderPrefs: api.get, updateReminderPrefs: api.put, dailyCheckin: api.checkin } };
});
vi.mock('../../session/mode', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../session/mode')>()), useIsLocalMode: () => mode.local }));

const PREFS = { kinds: { period: true, receipts: true, bankTexts: false, quietDays: true, owed: true, streak: true }, bestTime: 'learn', daysOff: [], tips: true };

function wrap() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <PhoneRemindersGroup />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  mode.local = false;
  for (const fn of Object.values(api)) fn.mockReset();
  api.checkin.mockResolvedValue({ phones: 2 });
});

/** MUT-604: You › Notifications' Phone reminders group. */
describe('PhoneRemindersGroup', () => {
  it('shows a switch per kind and the Tips switch, with the phones they reach', async () => {
    api.get.mockResolvedValue(PREFS);
    wrap();
    expect(await screen.findByRole('switch', { name: 'Accountant’s date' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Bank texts' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Tips' })).toBeInTheDocument();
    expect(await screen.findByText('On for 2 phones')).toBeInTheDocument();
  });

  it('a switch sends only that kind', async () => {
    api.get.mockResolvedValue(PREFS);
    api.put.mockResolvedValue({ ...PREFS, kinds: { ...PREFS.kinds, bankTexts: true } });
    wrap();
    await userEvent.click(await screen.findByRole('switch', { name: 'Bank texts' }));
    expect(api.put).toHaveBeenCalledWith({ kinds: { bankTexts: true } });
  });

  it('says so in place when saving fails', async () => {
    api.get.mockResolvedValue(PREFS);
    api.put.mockRejectedValue(new Error('x'));
    wrap();
    await userEvent.click(await screen.findByRole('switch', { name: 'Tips' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
  });

  it('draws nothing on this device\'s local portal', () => {
    mode.local = true;
    wrap();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
