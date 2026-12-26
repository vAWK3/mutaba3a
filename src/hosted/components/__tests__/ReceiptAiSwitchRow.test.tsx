import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError, type Me } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MeProvider, ME_KEY } from '../../session/me';
import { me } from '../../__tests__/harness';
import { ReceiptAiSwitchRow } from '../ReceiptAiSwitchRow';
import he from '../../i18n/he.json';

const api = vi.hoisted(() => ({ set: vi.fn(), answer: vi.fn() }));
const analytics = vi.hoisted(() => ({ answered: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackAiConsentAnswered: analytics.answered }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, setReceiptAi: api.set, answerConsent: api.answer } };
});

type ReceiptAi = NonNullable<Me['receiptAi']>;
const state = (over: Partial<ReceiptAi> = {}): ReceiptAi => ({ on: false, available: true, offer: true, ask: null, missedCount: 0, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2027-01-01', window: 'month' }, ...over });

/** The row reads the person from the cache, as the app does, so an answer written there re-renders it. */
function Provided({ children }: { children: ReactNode }) {
  const { data } = useQuery<Me>({ queryKey: ME_KEY, queryFn: () => Promise.reject(new Error('cached')), staleTime: Infinity });
  return data ? <MeProvider me={data}>{children}</MeProvider> : null;
}

/** MUT-1253: the `receipt_ai` agreement in /v1/me `consents`: a yes under v1, or never answered. */
const AGREED = { id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes' as const, answeredAt: '2026-12-04T09:00:00.000Z' }, ask: false };
const NEVER = { id: 'receipt_ai', version: 2, answer: null, ask: true };

function wrap(receiptAi: ReceiptAi | undefined, language: 'en' | 'ar' | 'he' = 'en', agreement: typeof AGREED | typeof NEVER = AGREED) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  queryClient.setQueryData(ME_KEY, { ...me(), consents: [agreement], ...(receiptAi ? { receiptAi } : {}) });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <Provided>
          <ReceiptAiSwitchRow />
        </Provided>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  localStorage.clear();
  api.set.mockReset();
  api.answer.mockReset();
  analytics.answered.mockReset();
});

/** MUT-1011: You › App's "Read receipts with AI" switch. */
describe('ReceiptAiSwitchRow', () => {
  it('is off by default and, agreed already, turns on and is remembered from the server\'s answer', async () => {
    api.set.mockResolvedValue(state({ on: true, offer: false }));
    wrap(state());
    const toggle = screen.getByRole('switch', { name: /Read receipts with AI/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull();
    expect(api.answer).not.toHaveBeenCalled();
    expect(api.set).toHaveBeenCalledWith({ on: true, at: 'settings' });
    await waitFor(() => expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'true'));
  });

  it('turns off', async () => {
    api.set.mockResolvedValue(state({ on: false }));
    wrap(state({ on: true, offer: false }));
    const toggle = screen.getByRole('switch', { name: /Read receipts with AI/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith({ on: false, at: 'settings' });
    await waitFor(() => expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false'));
  });

  it('is absent when the server says AI reading is not available (Starter, or the flag is off), or says nothing', () => {
    wrap(state({ available: false, offer: false }));
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is absent when /v1/me carries no receiptAi at all', () => {
    wrap(undefined);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('on, says this month\'s count; off, says none', () => {
    wrap(state({ on: true, offer: false, cap: { used: 37, limit: 100, level: 'ok', resetsOn: '2027-01-01' } }));
    expect(screen.getByText(/37 of 100 this month/)).toBeInTheDocument();
  });

  it('at the cap, says when it resets instead of the count', () => {
    wrap(state({ on: true, offer: false, cap: { used: 100, limit: 100, level: 'at_cap', resetsOn: '2027-01-01' } }));
    expect(screen.getByText(/This month's AI reads are used · Resets Jan 1, 2027/)).toBeInTheDocument();
    expect(screen.queryByText(/of 100 this month/)).toBeNull();
  });

  it('MUT-1253: never agreed, turning on opens the agreement; Agree and turn on records it from settings, then turns on', async () => {
    api.answer.mockResolvedValue(AGREED);
    api.set.mockResolvedValue(state({ on: true, offer: false }));
    const queryClient = wrap(state(), 'en', NEVER);
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    const sheet = screen.getByRole('complementary', { name: 'Read receipts with AI?' });
    expect(api.set).not.toHaveBeenCalled();
    for (const point of [
      "Receipts and invoices our reader can't finish go to Anthropic's AI, in whatever region Anthropic uses.",
      'AI can make mistakes. Check each receipt before you approve it.',
      "We're responsible for MTB3A and your data on our servers, not for what the AI reads.",
    ])
      expect(within(sheet).getByText(point)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Agree and turn on' }));
    expect(api.answer).toHaveBeenCalledWith('receipt_ai', { version: 2, choice: 'yes', source: 'settings', surface: 'portal' });
    await waitFor(() => expect(api.set).toHaveBeenCalledWith({ on: true, at: 'settings' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'true'));
    expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull();
    expect(queryClient.getQueryData<Me>(ME_KEY)?.consents).toEqual([AGREED]);
  });

  it('MUT-1253: Not now leaves it off and sends nothing', async () => {
    wrap(state(), 'en', NEVER);
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull();
    expect(api.answer).not.toHaveBeenCalled();
    expect(api.set).not.toHaveBeenCalled();
    expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('MUT-1253: turning off never asks', async () => {
    api.set.mockResolvedValue(state({ on: false }));
    wrap(state({ on: true, offer: false }), 'en', NEVER);
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(api.set).toHaveBeenCalledWith({ on: false, at: 'settings' });
  });

  it('MUT-1253: the server refusing for want of the agreement opens it again', async () => {
    api.set.mockRejectedValueOnce(new ApiError(409, 'AI_AGREEMENT_REQUIRED', 'Agree first'));
    wrap(state());
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    expect(await screen.findByRole('complementary', { name: 'Read receipts with AI?' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('MUT-1253: a failed agreement says so in place and does not turn on', async () => {
    api.answer.mockRejectedValue(new Error('down'));
    wrap(state(), 'en', NEVER);
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Agree and turn on' }));
    expect(await screen.findByRole('status')).toHaveTextContent("Couldn't save. Try again.");
    expect(api.set).not.toHaveBeenCalled();
  });

  it('MUT-1253: the agreement in Arabic', async () => {
    wrap(state(), 'ar', NEVER);
    await userEvent.click(screen.getByRole('switch'));
    const sheet = screen.getByRole('complementary', { name: 'قراءة الإيصالات بالذكاء الاصطناعي؟' });
    expect(within(sheet).getByRole('button', { name: 'موافقة وتشغيل' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'ليس الآن' })).toBeInTheDocument();
    expect(within(sheet).getByText('قد يُخطئ الذكاء الاصطناعي. راجِع كل إيصال قبل اعتماده.')).toBeInTheDocument();
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(3);
  });

  it('MUT-1253: the agreement in Hebrew (behind VITE_HEBREW_UI) is the ticket\'s wording', () => {
    expect(he.hosted.consentAsk.receiptAi).toEqual({
      title: 'לקרוא קבלות עם AI?',
      point1: 'קבלות וחשבוניות שהקורא שלנו לא מצליח להשלים נשלחות ל-AI של Anthropic, בכל אזור ש-Anthropic משתמשת בו.',
      point2: 'AI עלול לטעות. כדאי לבדוק כל קבלה לפני האישור.',
      point3: 'אנחנו אחראים ל-MTB3A ולנתונים שלכם בשרתים שלנו, לא למה שה-AI קורא.',
      accept: 'אישור והפעלה',
      decline: 'לא עכשיו',
    });
  });

  it('Arabic reads right to left with the reset date', () => {
    wrap(state({ on: true, offer: false, cap: { used: 100, limit: 100, level: 'at_cap', resetsOn: '2027-01-01' } }), 'ar');
    expect(screen.getByRole('switch', { name: /قراءة الإيصالات بالذكاء الاصطناعي/ })).toBeInTheDocument();
    expect(screen.getByText(/انتهت قراءات هذا الشهر · تتجدّد/)).toBeInTheDocument();
  });

  it('says so in place when the save failed, and keeps what the server has', async () => {
    api.set.mockRejectedValue(new Error('down'));
    wrap(state());
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    expect(await screen.findByRole('status')).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('PT12 (MUT-1647): a Starter person reads the week: «1 من 3 هذا الأسبوع», and at the limit the reset weekday', () => {
    wrap(state({ on: true, offer: false, cap: { used: 1, limit: 3, level: 'ok', resetsOn: '2026-12-20', window: 'week' } }), 'ar');
    expect(screen.getByText('1 من 3 هذا الأسبوع')).toBeInTheDocument();
  });

  it('PT12: at the weekly limit, the reset day is a weekday', () => {
    wrap(state({ on: true, offer: false, cap: { used: 3, limit: 3, level: 'at_cap', resetsOn: '2026-12-20', window: 'week' } }));
    expect(screen.getByText(/This week's AI reads are used · Resets Sunday/)).toBeInTheDocument();
  });

  it('PT13: off from the row says no from settings; on says yes', async () => {
    api.set.mockResolvedValue(state({ on: false }));
    wrap(state({ on: true, offer: false }));
    await userEvent.click(screen.getByRole('switch', { name: /Read receipts with AI/ }));
    await waitFor(() => expect(analytics.answered).toHaveBeenCalledWith('no', 'settings', 'none'));
  });
});
