import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MailPrefsGroup } from '../MailPrefsGroup';

const api = vi.hoisted(() => ({ prefs: vi.fn(), set: vi.fn(), summary: vi.fn(), setSummary: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, mailPrefs: api.prefs, setMailPref: api.set, monthlySummaryMail: api.summary, setMonthlySummaryMail: api.setSummary } };
});

function wrap(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <MailPrefsGroup />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const ALL_ON = { accountantNotices: { on: true }, periodNotices: { on: true }, dailyCheckin: { on: true }, pilotEnd: { on: true }, productNews: { on: true } };

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.summary.mockResolvedValue({ on: true });
});

/** MUT-615: You › Notifications' Email group. */
describe('MailPrefsGroup', () => {
  it('lists the categories and the monthly summary, all on', async () => {
    api.prefs.mockResolvedValue(ALL_ON);
    wrap();
    expect(await screen.findByRole('switch', { name: 'Accountant notices' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: /^Periods/ })).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByRole('switch', { name: /Monthly summary email/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Email' })).toBeInTheDocument();
  });

  it('MUT-1233: Product news is the fourth row, once a month, and turns off like the others', async () => {
    api.prefs.mockResolvedValue(ALL_ON);
    api.set.mockResolvedValue({ category: 'productNews', on: false });
    wrap();
    const news = await screen.findByRole('switch', { name: /^Product news/ });
    expect(news).toHaveAttribute('aria-checked', 'true');
    expect(news).toHaveAccessibleName(/Once a month/);
    await userEvent.click(news);
    expect(api.set).toHaveBeenCalledWith('productNews', false);
    await waitFor(() => expect(news).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByText('Unsubscribed')).toBeInTheDocument();
  });

  it('turns a category off, and says Unsubscribed on a row already off', async () => {
    api.prefs.mockResolvedValue({ ...ALL_ON, periodNotices: { on: false } });
    api.set.mockResolvedValue({ category: 'accountantNotices', on: false });
    wrap();
    expect(await screen.findByText('Unsubscribed')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Accountant notices' });
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith('accountantNotices', false);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByRole('switch', { name: /^Periods/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('says so when the save failed and keeps what the server has', async () => {
    api.prefs.mockResolvedValue(ALL_ON);
    api.set.mockRejectedValue(new Error('down'));
    wrap();
    const toggle = await screen.findByRole('switch', { name: 'Accountant notices' });
    await userEvent.click(toggle);
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('is hidden until the server answers, and on a server without the route', async () => {
    api.prefs.mockRejectedValue(new Error('404'));
    wrap();
    await waitFor(() => expect(api.prefs).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Email' })).not.toBeInTheDocument();
  });

  it('reads in Arabic', async () => {
    api.prefs.mockResolvedValue(ALL_ON);
    wrap('ar');
    expect(await screen.findByRole('switch', { name: 'إشعارات المحاسب' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'البريد' })).toBeInTheDocument();
  });
});
