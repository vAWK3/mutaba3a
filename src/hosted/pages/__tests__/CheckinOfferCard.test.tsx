import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CheckinOfferCard } from '../home/CheckinOfferCard';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), prompts: vi.fn(), answer: vi.fn(), setPref: vi.fn(), track: vi.fn() }));
const mode = vi.hoisted(() => ({ local: false }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, dailyCheckin: api.get, updateDailyCheckin: api.put, userPrompts: api.prompts, answerCheckinPrompt: api.answer, setMailPref: api.setPref } };
});
vi.mock('../../session/mode', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../session/mode')>()), useIsLocalMode: () => mode.local }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackPortal: api.track }));

const DUE = { push: false, email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Asia/Jerusalem', enabled: true, phones: 0, offerDue: true };
const PROMPT = { prompts: { dailyCheckin: { timesShown: 1, hiddenUntil: null, lastAnswer: 'later', stoppedAt: null, due: true } } };

function show(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <CheckinOfferCard />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  mode.local = false;
  for (const fn of Object.values(api)) fn.mockReset();
  api.prompts.mockResolvedValue(PROMPT);
});

/** MUT-1004: the one calm Home offer of the daily check-in, by email. */
describe('CheckinOfferCard', () => {
  it('shows when the server says it is due, and counts the showing as attempt two', async () => {
    api.get.mockResolvedValue(DUE);
    show();
    expect(await screen.findByRole('heading', { name: 'A daily check-in by email?' })).toBeInTheDocument();
    expect(screen.getByText('Anything to log from today?')).toBeInTheDocument();
    await waitFor(() => expect(api.track).toHaveBeenCalledWith('daily_checkin_prompt_shown', { attempt: 'second', place: 'portal_card' }));
  });

  it('Turn on puts the email on, answers the ask accept, and says so to the analytics', async () => {
    api.get.mockResolvedValueOnce(DUE).mockResolvedValue({ ...DUE, email: true, offerDue: false });
    api.put.mockResolvedValue({ ...DUE, email: true, offerDue: false });
    api.setPref.mockResolvedValue({ category: 'dailyCheckin', on: true });
    api.answer.mockResolvedValue({});
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith({ email: true }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith('accept'));
    await waitFor(() => expect(api.track).toHaveBeenCalledWith('daily_checkin_prompt_answered', { answer: 'turn_on', place: 'portal_card', attempt: 'second' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'A daily check-in by email?' })).not.toBeInTheDocument());
  });

  it('Not now answers later and the card goes', async () => {
    api.get.mockResolvedValueOnce(DUE).mockResolvedValue({ ...DUE, offerDue: false });
    api.answer.mockResolvedValue({});
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith('later'));
    expect(api.put).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'A daily check-in by email?' })).not.toBeInTheDocument());
  });

  it('is not shown when the server says it is not due', async () => {
    api.get.mockResolvedValue({ ...DUE, offerDue: false });
    show();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'A daily check-in by email?' })).not.toBeInTheDocument();
  });

  it('is never asked for on this device’s local portal', async () => {
    mode.local = true;
    api.get.mockResolvedValue(DUE);
    show();
    expect(screen.queryByRole('heading', { name: 'A daily check-in by email?' })).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('reads in Arabic', async () => {
    api.get.mockResolvedValue(DUE);
    show('ar');
    expect(await screen.findByRole('heading', { name: 'سؤال آخر اليوم بالبريد؟' })).toBeInTheDocument();
  });
});
