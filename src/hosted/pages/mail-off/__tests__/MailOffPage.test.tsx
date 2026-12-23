import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ApiError } from '../../../api/client';
import { MailOffPage } from '../MailOffPage';

const hoisted = vi.hoisted(() => ({ hash: 'tok.sig', search: {} as Record<string, unknown>, navigate: vi.fn(), mailPreference: vi.fn(), offerMailPreference: vi.fn(), categoryMailPreference: vi.fn(), marketingOff: vi.fn(), count: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), countPublicPage: hoisted.count }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...real, useLocation: () => ({ hash: hoisted.hash, search: hoisted.search, pathname: '/mail-off' }), useNavigate: () => hoisted.navigate };
});
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return { ...real, api: { ...real.api, mailPreference: hoisted.mailPreference, offerMailPreference: hoisted.offerMailPreference, categoryMailPreference: hoisted.categoryMailPreference, marketingOff: hoisted.marketingOff } };
});
vi.mock('../../../components/Brand', () => ({ LanguageControl: () => null, Wordmark: () => null }));

function show(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  render(
    <HostedLanguageProvider>
      <MailOffPage />
    </HostedLanguageProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  hoisted.hash = 'tok.sig';
  hoisted.search = {};
  hoisted.navigate.mockReset();
  hoisted.mailPreference.mockReset();
  hoisted.offerMailPreference.mockReset();
  hoisted.categoryMailPreference.mockReset();
  hoisted.marketingOff.mockReset();
  hoisted.count.mockReset();
});

/** MUT-535 (D8): the monthly summary's turn-it-off page. */
describe('MailOffPage', () => {
  it('changes nothing on opening: it asks first (a link scanner never presses), and drops the token from the URL', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Turn off the monthly summary?' })).toBeInTheDocument();
    expect(hoisted.mailPreference).not.toHaveBeenCalled();
    expect(hoisted.navigate).toHaveBeenCalledWith({ to: '/mail-off', hash: '', replace: true });
  });

  it('turns it off with the token, then offers to turn it back on', async () => {
    hoisted.mailPreference.mockResolvedValueOnce({ on: false }).mockResolvedValueOnce({ on: true });
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(hoisted.mailPreference).toHaveBeenCalledWith('tok.sig', false);
    expect(await screen.findByRole('heading', { name: 'The monthly summary is off.' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it back on' }));
    expect(hoisted.mailPreference).toHaveBeenLastCalledWith('tok.sig', true);
    expect(await screen.findByRole('heading', { name: 'The monthly summary is on.' })).toBeInTheDocument();
  });

  it('points at Settings › Notifications when the link no longer works', async () => {
    hoisted.mailPreference.mockRejectedValue(new ApiError(404, 'NOT_FOUND' as never, 'This link no longer works', null, null, null));
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(await screen.findByText('This link no longer works. You can turn it off in Settings › Notifications.')).toBeInTheDocument();
  });

  it('says so when the server can’t be reached, and lets the person try again', async () => {
    hoisted.mailPreference.mockRejectedValue(new TypeError('network'));
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn it off' })).toBeEnabled();
  });

  it('with no token at all, says the link doesn’t work', () => {
    hoisted.hash = '';
    show();
    expect(screen.getByText('This link no longer works. You can turn it off in Settings › Notifications.')).toBeInTheDocument();
  });

  it('reads in Arabic', () => {
    show('ar');
    expect(screen.getByRole('heading', { name: 'إيقاف الملخّص الشهري؟' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أوقفه' })).toBeInTheDocument();
  });
});

/** ADR-279: the come-back offer's unsubscribe lands on the same page with `?mail=offers`. */
describe('MailOffPage for offers', () => {
  it('asks first, then turns promotional mail off and offers to turn it back on, leaving the monthly summary alone', async () => {
    hoisted.search = { mail: 'offers' };
    hoisted.offerMailPreference.mockResolvedValueOnce({ on: false }).mockResolvedValueOnce({ on: true });
    show();
    expect(screen.getByRole('heading', { name: 'Stop offers from MTB3A?' })).toBeInTheDocument();
    expect(hoisted.offerMailPreference).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(hoisted.offerMailPreference).toHaveBeenCalledWith('tok.sig', false);
    expect(hoisted.mailPreference).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: "You won't get offers from MTB3A." })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send me offers again' }));
    expect(hoisted.offerMailPreference).toHaveBeenLastCalledWith('tok.sig', true);
    expect(await screen.findByRole('heading', { name: 'Offers from MTB3A are on.' })).toBeInTheDocument();
  });

  it('says it in Arabic', () => {
    hoisted.search = { mail: 'offers' };
    show('ar');
    expect(screen.getByRole('heading', { name: 'إيقاف عروض متابعة؟' })).toBeInTheDocument();
  });
});

/** MUT-615: the reminder mail categories use the same page, asked first, with their own switch. */
describe('MailOffPage for a reminder mail category', () => {
  it('asks first, turns the category off with the token, confirms it, and offers to turn it back on', async () => {
    hoisted.search = { mail: 'period-notices' };
    hoisted.categoryMailPreference.mockResolvedValueOnce({ category: 'periodNotices', on: false }).mockResolvedValueOnce({ category: 'periodNotices', on: true });
    show();
    expect(screen.getByRole('heading', { name: 'Turn off “Periods”?' })).toBeInTheDocument();
    expect(hoisted.categoryMailPreference).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(hoisted.categoryMailPreference).toHaveBeenCalledWith('tok.sig', 'periodNotices', false);
    expect(await screen.findByRole('heading', { name: 'Turned off: Periods' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it back on' }));
    expect(hoisted.categoryMailPreference).toHaveBeenLastCalledWith('tok.sig', 'periodNotices', true);
    expect(await screen.findByRole('heading', { name: 'Turned on: Periods' })).toBeInTheDocument();
  });

  it('MUT-1104: the pilot-end series has its own category (?mail=pilot-end), asked first', async () => {
    hoisted.search = { mail: 'pilot-end' };
    hoisted.categoryMailPreference.mockResolvedValueOnce({ category: 'pilotEnd', on: false });
    show();
    expect(screen.getByRole('heading', { name: 'Turn off “Pilot ending”?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(hoisted.categoryMailPreference).toHaveBeenCalledWith('tok.sig', 'pilotEnd', false);
    expect(await screen.findByRole('heading', { name: 'Turned off: Pilot ending' })).toBeInTheDocument();
  });

  it('MUT-1233: the monthly product news has its own category (?mail=product-news), asked first', async () => {
    hoisted.search = { mail: 'product-news' };
    hoisted.categoryMailPreference.mockResolvedValueOnce({ category: 'productNews', on: false });
    show();
    expect(screen.getByRole('heading', { name: 'Turn off “Product news”?' })).toBeInTheDocument();
    expect(hoisted.categoryMailPreference).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(hoisted.categoryMailPreference).toHaveBeenCalledWith('tok.sig', 'productNews', false);
    expect(await screen.findByRole('heading', { name: 'Turned off: Product news' })).toBeInTheDocument();
  });

  it('says the link no longer works on a 404, pointing at Settings › Notifications', async () => {
    hoisted.search = { mail: 'accountant-notices' };
    hoisted.categoryMailPreference.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'gone'));
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    expect(await screen.findByText(/Settings › Notifications/)).toBeInTheDocument();
  });
});

/** MUT-2054: `?mail=weekly-guide`, with "Stop all marketing mail". */
describe('MailOffPage: the weekly guide', () => {
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
  const heading = (name: string) => screen.findByRole('heading', { name });

  beforeEach(() => {
    hoisted.search = { mail: 'weekly-guide' };
  });

  it('stops only the weekly guide, counts it, then stops all marketing mail and undoes that', async () => {
    hoisted.categoryMailPreference.mockResolvedValueOnce({ category: 'weeklyGuide', on: false, marketingEmail: { on: true } }).mockResolvedValueOnce({ category: 'productNews', on: true });
    hoisted.marketingOff.mockResolvedValue({ on: false });
    show();
    expect(screen.getByRole('heading', { name: 'Turn off “Weekly guide”?' })).toBeInTheDocument();
    await press('Turn it off');
    expect(hoisted.categoryMailPreference).toHaveBeenCalledWith('tok.sig', 'weeklyGuide', false);
    expect(await heading('Turned off: Weekly guide')).toBeInTheDocument();
    expect(hoisted.count).toHaveBeenCalledWith({ event: 'mail_prefs_changed', properties: { category: 'weekly_guide', state: 'off', place: 'mail_link' } });
    await press('Stop all marketing mail');
    expect(hoisted.marketingOff).toHaveBeenCalledWith('tok.sig');
    expect(await heading('All marketing mail is off.')).toBeInTheDocument();
    await press('Turn it back on');
    expect(hoisted.categoryMailPreference).toHaveBeenLastCalledWith('tok.sig', 'productNews', true);
    expect(await heading('Turned off: Weekly guide')).toBeInTheDocument();
  });

  it('a person already off marketing email goes straight to all off', async () => {
    hoisted.categoryMailPreference.mockResolvedValue({ category: 'weeklyGuide', on: false, marketingEmail: { on: false } });
    show();
    await press('Turn it off');
    expect(await heading('All marketing mail is off.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop all marketing mail' })).not.toBeInTheDocument();
  });

  it('keeps both buttons for another try when the server can’t be reached', async () => {
    hoisted.categoryMailPreference.mockResolvedValue({ category: 'weeklyGuide', on: false, marketingEmail: { on: true } });
    hoisted.marketingOff.mockRejectedValue(new TypeError('network'));
    show();
    await press('Turn it off');
    await heading('Turned off: Weekly guide');
    await press('Stop all marketing mail');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop all marketing mail' })).toBeEnabled();
  });

  it('offers no stop-all for another category', async () => {
    hoisted.search = { mail: 'period-notices' };
    hoisted.categoryMailPreference.mockResolvedValue({ category: 'periodNotices', on: false });
    show();
    await press('Turn it off');
    await heading('Turned off: Periods');
    expect(screen.queryByRole('button', { name: 'Stop all marketing mail' })).not.toBeInTheDocument();
    expect(hoisted.count).not.toHaveBeenCalled();
  });
});
