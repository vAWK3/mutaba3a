import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { DailyCheckinGroup } from '../DailyCheckinGroup';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), prefs: vi.fn(), setPref: vi.fn() }));
const mode = vi.hoisted(() => ({ local: false }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, dailyCheckin: api.get, updateDailyCheckin: api.put, mailPrefs: api.prefs, setMailPref: api.setPref } };
});
vi.mock('../../session/mode', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../session/mode')>()), useIsLocalMode: () => mode.local }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackPortal: vi.fn() }));

const BASE = { push: false, email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Asia/Jerusalem', enabled: true, phones: 0, offerDue: false };
const ALL_ON = { accountantNotices: { on: true }, periodNotices: { on: true }, dailyCheckin: { on: true } };

function wrap(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <DailyCheckinGroup />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  mode.local = false;
  for (const fn of Object.values(api)) fn.mockReset();
  api.prefs.mockResolvedValue(ALL_ON);
});

/** MUT-1004: You › Notifications' Daily check-in group. */
describe('DailyCheckinGroup', () => {
  it('shows email, time, days and the phone row, read-only', async () => {
    api.get.mockResolvedValue({ ...BASE, phones: 1 });
    wrap();
    expect(await screen.findByRole('switch', { name: 'By email' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('combobox', { name: 'Time' })).toHaveValue('19:30');
    expect(screen.getByRole('button', { name: 'Sun' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Fri' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('On for 1 phone')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Daily check-in' })).toBeInTheDocument();
  });

  it('says No phone with none', async () => {
    api.get.mockResolvedValue(BASE);
    wrap();
    expect(await screen.findByText('No phone')).toBeInTheDocument();
  });

  it('turns the email on, and changes the time and the days, each as a partial change', async () => {
    api.get.mockResolvedValue(BASE);
    api.put.mockImplementation(async (patch: object) => ({ ...BASE, ...patch }));
    wrap();
    await userEvent.click(await screen.findByRole('switch', { name: 'By email' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith({ email: true }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Time' }), '18:00');
    await waitFor(() => expect(api.put).toHaveBeenCalledWith({ time: '18:00' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fri' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith({ days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'] }));
  });

  it('reads off when the mail category is off, and turning it on puts the category right first', async () => {
    api.get.mockResolvedValue({ ...BASE, email: true });
    api.prefs.mockResolvedValue({ ...ALL_ON, dailyCheckin: { on: false } });
    api.setPref.mockResolvedValue({ category: 'dailyCheckin', on: true });
    api.put.mockResolvedValue({ ...BASE, email: true });
    wrap();
    const toggle = await screen.findByRole('switch', { name: 'By email' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    await waitFor(() => expect(api.setPref).toHaveBeenCalledWith('dailyCheckin', true));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith({ email: true }));
  });

  it('says so when the save failed', async () => {
    api.get.mockResolvedValue(BASE);
    api.put.mockRejectedValue(new Error('down'));
    wrap();
    await userEvent.click(await screen.findByRole('switch', { name: 'By email' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
  });

  it('is hidden while the operator has the check-in off, on the local portal, and before the server answers', async () => {
    api.get.mockResolvedValue({ ...BASE, enabled: false });
    wrap();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Daily check-in' })).not.toBeInTheDocument();
  });

  it('draws nothing on a server without the route (a 404)', async () => {
    api.get.mockRejectedValue(new Error('404'));
    wrap();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Daily check-in' })).not.toBeInTheDocument();
  });

  it('is not even asked for on this device’s local portal', async () => {
    mode.local = true;
    api.get.mockResolvedValue(BASE);
    wrap();
    expect(screen.queryByRole('heading', { name: 'Daily check-in' })).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('reads in Arabic', async () => {
    api.get.mockResolvedValue({ ...BASE, phones: 2 });
    wrap('ar');
    expect(await screen.findByRole('switch', { name: 'بالبريد' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'الأحد' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'سؤال آخر اليوم' })).toBeInTheDocument();
  });
});
