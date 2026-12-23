import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MailPrefsGroup } from '../MailPrefsGroup';

const api = vi.hoisted(() => ({ prefs: vi.fn(), set: vi.fn(), summary: vi.fn(), setSummary: vi.fn(), track: vi.fn(), info: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackPortal: api.track }));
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

/** MUT-2054 (wireframe A): Weekly guide nested under Marketing email. */
describe('MailPrefsGroup: the weekly guide', () => {
  const WITH_GUIDE = { ...ALL_ON, weeklyGuide: { on: true } };
  const marketing = () => screen.findByRole('switch', { name: /^Marketing email/ });
  const guide = () => screen.queryByRole('switch', { name: /^Weekly guide/ });

  it('nests Weekly guide under Marketing email, and turns it off with its own change and event', async () => {
    api.prefs.mockResolvedValue(WITH_GUIDE);
    api.set.mockResolvedValue({ category: 'weeklyGuide', on: false });
    wrap();
    await marketing();
    expect(screen.queryByRole('switch', { name: /^Product news/ })).not.toBeInTheDocument();
    expect(guide()).toHaveAccessibleName(/Sundays/);
    await userEvent.click(guide()!);
    expect(api.set).toHaveBeenCalledWith('weeklyGuide', false);
    await waitFor(() => expect(guide()).toHaveAttribute('aria-checked', 'false'));
    expect(guide()).toHaveAccessibleName(/Unsubscribed/);
    expect(api.track).toHaveBeenCalledWith('mail_prefs_changed', { category: 'weekly_guide', state: 'off', place: 'portal_settings' });
  });

  it('folds Weekly guide away while Marketing email is off, and brings its value back with it', async () => {
    api.prefs.mockResolvedValue(WITH_GUIDE);
    api.set.mockImplementation((category: string, on: boolean) => Promise.resolve({ category, on }));
    wrap();
    await userEvent.click(await marketing());
    expect(api.set).toHaveBeenCalledWith('productNews', false);
    await waitFor(() => expect(guide()).not.toBeInTheDocument());
    await userEvent.click(await marketing());
    await waitFor(() => expect(guide()).toHaveAttribute('aria-checked', 'true'));
    expect(api.track).not.toHaveBeenCalledWith('mail_prefs_changed', expect.anything());
  });

  it('a failed save says so and keeps what the server has', async () => {
    api.prefs.mockResolvedValue(WITH_GUIDE);
    api.set.mockRejectedValue(new Error('down'));
    wrap();
    await marketing();
    await userEvent.click(guide()!);
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(guide()).toHaveAttribute('aria-checked', 'true');
    expect(api.track).not.toHaveBeenCalledWith('mail_prefs_changed', expect.anything());
  });

  it('has an (i) on both rows', async () => {
    api.prefs.mockResolvedValue(WITH_GUIDE);
    wrap();
    await marketing();
    const [first, second] = screen.getAllByRole('button', { name: 'What does this mean?' });
    await userEvent.click(first!);
    expect(screen.getByText('Product news, offers and the weekly guide. Off stops all three.')).toBeInTheDocument();
    await userEvent.click(second!);
    expect(screen.getByText('A feature that’s new to you, by mail.')).toBeInTheDocument();
  });

  it('keeps the Product news row when the server answers no weekly guide', async () => {
    api.prefs.mockResolvedValue({ ...ALL_ON, weeklyGuide: null });
    wrap();
    expect(await screen.findByRole('switch', { name: /^Product news/ })).toBeInTheDocument();
    expect(guide()).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /^Marketing email/ })).not.toBeInTheDocument();
  });
});
