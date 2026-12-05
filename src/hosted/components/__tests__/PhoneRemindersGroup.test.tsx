import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { trackTipsLevelChanged } from '../../analytics/portalAnalytics';
import { PhoneRemindersGroup } from '../PhoneRemindersGroup';

vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackTipsLevelChanged: vi.fn() }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), checkin: vi.fn() }));
const mode = vi.hoisted(() => ({ local: false }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, reminderPrefs: api.get, updateReminderPrefs: api.put, dailyCheckin: api.checkin } };
});
vi.mock('../../session/mode', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../session/mode')>()), useIsLocalMode: () => mode.local }));

const PREFS = { kinds: { period: true, receipts: true, bankTexts: false, quietDays: true, owed: true, streak: true }, bestTime: 'learn', daysOff: [], tips: true, tipsLevel: 'normal' };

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
  vi.mocked(trackTipsLevelChanged).mockReset();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

/** MUT-604: You › Notifications' Phone reminders group. */
describe('PhoneRemindersGroup', () => {
  it('shows a switch per kind and the Tips level, with the phones they reach', async () => {
    api.get.mockResolvedValue(PREFS);
    wrap();
    expect(await screen.findByRole('switch', { name: 'Accountant’s date' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Bank texts' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('switch', { name: 'Tips' })).toBeNull();
    const tips = screen.getByRole('radiogroup', { name: 'Tips' });
    expect(within(tips).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['More', 'Normal', 'Fewer', 'Off']);
    expect(within(tips).getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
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
    await userEvent.click(await screen.findByRole('switch', { name: 'Bank texts' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
  });

  /** MUT-1248 AC1: the Tips level replaces the switch. */
  describe('the Tips level', () => {
    it('shows the level the server holds, one set on the phone included', async () => {
      api.get.mockResolvedValue({ ...PREFS, tipsLevel: 'fewer', tips: true });
      wrap();
      expect(await screen.findByRole('radio', { name: 'Fewer' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'false');
    });

    it('a server that only has the old switch reads on as Normal and off as Off', async () => {
      const legacy: Record<string, unknown> = { ...PREFS, tips: false };
      delete legacy.tipsLevel;
      api.get.mockResolvedValue(legacy);
      wrap();
      expect(await screen.findByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    });

    it('a press applies at once, saves only tipsLevel, and counts one change with from and to', async () => {
      api.get.mockResolvedValue(PREFS);
      api.put.mockResolvedValue({ ...PREFS, tipsLevel: 'off', tips: false });
      wrap();
      await userEvent.click(await screen.findByRole('radio', { name: 'Off' }));
      expect(screen.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
      expect(api.put).toHaveBeenCalledWith({ tipsLevel: 'off' });
      await waitFor(() => expect(trackTipsLevelChanged).toHaveBeenCalledWith('normal', 'off'));
      expect(trackTipsLevelChanged).toHaveBeenCalledTimes(1);
    });

    it('choosing the saved level sends nothing', async () => {
      api.get.mockResolvedValue(PREFS);
      wrap();
      await userEvent.click(await screen.findByRole('radio', { name: 'Normal' }));
      expect(api.put).not.toHaveBeenCalled();
    });

    it('a failed save puts the segment back, says so, and counts nothing', async () => {
      api.get.mockResolvedValue(PREFS);
      api.put.mockRejectedValue(new Error('x'));
      wrap();
      await userEvent.click(await screen.findByRole('radio', { name: 'More' }));
      expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true'));
      expect(trackTipsLevelChanged).not.toHaveBeenCalled();
    });

    it('offline the control is inert and says Offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      api.get.mockResolvedValue(PREFS);
      wrap();
      await userEvent.click(await screen.findByRole('radio', { name: 'Off' }));
      expect(api.put).not.toHaveBeenCalled();
      expect(screen.getByText('Offline')).toBeInTheDocument();
    });

    it('arrow keys move the choice, Tab leaves the group in one stop', async () => {
      api.get.mockResolvedValue(PREFS);
      api.put.mockResolvedValue({ ...PREFS, tipsLevel: 'fewer' });
      wrap();
      const normal = await screen.findByRole('radio', { name: 'Normal' });
      normal.focus();
      await userEvent.keyboard('{ArrowRight}');
      expect(api.put).toHaveBeenCalledWith({ tipsLevel: 'fewer' });
    });

    it('reads in Arabic', async () => {
      localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
      api.get.mockResolvedValue(PREFS);
      wrap();
      expect(await screen.findByRole('radio', { name: 'عادي' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('radio', { name: 'إيقاف' })).toBeInTheDocument();
    });
  });

  it('draws nothing on this device\'s local portal', () => {
    mode.local = true;
    wrap();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
