import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { isolateAmount } from '../../lib/utils';
import { trackMoneyInSaved, trackMonthAnswered } from '../analytics/moneyIn';
import { ApiError, api, type Currency, type HostedProfile, type Schemas } from '../api/client';
import { useToast } from '../components/Toast';
import { minorToDecimal } from '../format/currencies';
import { formatDecimal } from '../format/DecimalAmount';
import { formatMonthName, todayInZone } from '../format/dates';
import { profileKey, useMeOrNull } from '../session/me';
import { createAttemptKey } from './attemptKey';
import { invalidateIncome } from './incomeQueries';
import { moneyKindKey, payDateIn, useMoneyInOn, type MoneyKind, type RegularItem, type RegularQuestion } from './moneyIn';
import { useCursorList } from './queries';
import { putToSignedUrl } from './receiptUpload';

const regularKey = (profileId: string) => profileKey(profileId, 'regular-items');

export const useRegularItems = (profileId: string, enabled: boolean) =>
  useQuery({ queryKey: regularKey(profileId), queryFn: ({ signal }) => api.regularItems(profileId, signal), enabled });

const RECEIVED_PAGE = 50;

/**
 * MUT-2782: what came in, newest money date first across pages (`/v1/payments` pages the oldest logged first). Keyed
 * under 'payments', so every save that re-reads payments re-reads it.
 */
export const useReceivedFeed = (profileId: string) =>
  useCursorList(profileKey(profileId, 'payments', 'feed'), async (cursor) => {
    const page = await api.profileEntries(profileId, { kinds: ['received'], limit: RECEIVED_PAGE, cursor });
    return { ...page, items: page.items.filter((e) => e.kind === 'received') };
  });

/** What the person paid themselves, which is money in on You (GET /v1/own-withdrawals). */
export const useOwnWithdrawals = (profileId: string, enabled: boolean) =>
  useQuery({ queryKey: profileKey(profileId, 'own-withdrawals'), queryFn: ({ signal }) => api.ownWithdrawals(profileId, signal), enabled });

export interface PayingBusiness {
  id: string;
  name: string;
  names?: HostedProfile['names'];
}

/** The businesses the person can pay themselves from: theirs, a sole trader, with Pay yourself on. */
export function usePayingBusinesses(enabled: boolean): PayingBusiness[] {
  const me = useMeOrNull();
  const on = enabled && me?.user.features.includes('own_withdrawals') === true;
  const owned = on ? me.profiles.filter((p) => p.type === 'BUSINESS' && p.owned) : [];
  const identities = useQueries({
    queries: owned.map((p) => ({ queryKey: profileKey(p.id, 'tax-identity'), queryFn: () => api.taxIdentity(p.id) })),
  });
  return owned.flatMap((p, i) => {
    const type = identities[i]?.data?.businessType;
    return type === 'LICENSED' || type === 'EXEMPT' ? [{ id: p.id, name: p.name, names: p.names }] : [];
  });
}

export function useRefreshMoneyIn(profileId: string) {
  const client = useQueryClient();
  return () => {
    invalidateIncome(client, profileId);
    for (const key of ['own-withdrawals', 'attachments'] as const) void client.invalidateQueries({ queryKey: profileKey(profileId, key) });
    return client.invalidateQueries({ queryKey: regularKey(profileId) });
  };
}

const reasonOf = (error: unknown): string | null => (error instanceof ApiError && error.details && typeof error.details === 'object' ? String((error.details as { reason?: unknown }).reason ?? '') || null : null);
/** The words of a write that failed. */
export const moneyInErrorKey = (error: unknown): string => {
  if (reasonOf(error) === 'ALREADY_ALLOCATED') return 'hosted.credits.errors.alreadyApplied';
  if (error instanceof ApiError && error.status === 409) return 'hosted.goals.errors.changed';
  return 'hosted.priceList.failed';
};

/** One write at a time; a retry of the same thing carries the same Idempotency-Key. */
function useOneAtATime() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async (work: () => Promise<void>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await work();
      return true;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}

export type MonthReply = Schemas['RegularMonthReply'];

/** Answering a month's question, and taking the answer back. Nothing is recorded without a press. */
export function useRegularAnswers(profileId: string) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const refresh = useRefreshMoneyIn(profileId);
  const { busy, run } = useOneAtATime();
  const [attempt] = useState(createAttemptKey);

  const failed = (error: unknown) => {
    toast(t(moneyInErrorKey(error)));
    void refresh();
  };

  const undo = (itemId: string, month: string, kind: MoneyKind | null | undefined, fromStatement = false) =>
    run(async () => {
      try {
        await api.undoRegularMonth(profileId, itemId, month, attempt.keyFor(['undo', itemId, month]));
        attempt.succeeded();
        trackMonthAnswered('undone', kind, fromStatement);
        await refresh();
      } catch (error) {
        failed(error);
      }
    });

  const answer = async (item: Pick<RegularItem, 'id' | 'moneyKind' | 'currency'>, month: string, reply: MonthReply): Promise<boolean> => {
    let saved = false;
    await run(async () => {
      try {
        const done = await api.answerRegularMonth(profileId, item.id, month, reply, attempt.keyFor([item.id, month, reply]));
        attempt.succeeded();
        saved = true;
        const fromStatement = reply.paymentId !== undefined;
        trackMonthAnswered(reply.answer === 'NOT_RECEIVED' ? 'not_received' : reply.amount === undefined ? 'received' : 'changed', item.moneyKind, fromStatement);
        await refresh();
        const message =
          done.answer?.state === 'RECEIVED'
            ? t('hosted.income.saved.receivedNoClient', { amount: isolateAmount(formatDecimal(done.answer.amount, item.currency, language)) })
            : `${t(moneyKindKey(item.moneyKind))} · ${formatMonthName(month, language)}: ${t('hosted.moneyIn.notReceived')}`;
        toast(message, { tone: 'info', motion: 'undo', action: { label: t('hosted.moneyPages.undo'), onAction: () => void undo(item.id, month, item.moneyKind, fromStatement) } });
      } catch (error) {
        failed(error);
      }
    });
    return saved;
  };

  return { busy, answer, undo };
}

export interface MoneyInDraft {
  kind: MoneyKind | null;
  minor: number;
  currency: Currency;
  payer: string;
  repeats: boolean;
  payDay: number;
  /** The day of a one-off. */
  date: string;
  /** From my business: the business it is paid from, when one can pay. */
  business: PayingBusiness | null;
  payslip: File | null;
}

export async function attachPayslip(profileId: string, paymentId: string, file: File, idempotencyKey: string): Promise<void> {
  const { attachment, upload } = await api.startPayslip(profileId, paymentId, { filename: file.name, mimeType: file.type, sizeBytes: file.size }, idempotencyKey);
  await putToSignedUrl(upload.url, upload.headers, file);
  await api.completePayslip(profileId, paymentId, attachment.id);
}

/**
 * The add drawer's save. A repeating amount is the item, and this month's answer when its payday has passed; money a
 * statement already has is left to its question, so it is counted once. From a business of the person's it is Pay yourself.
 */
export function useSaveMoneyIn(profile: HostedProfile) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const refresh = useRefreshMoneyIn(profile.id);
  const { busy, run } = useOneAtATime();
  const [attempt] = useState(createAttemptKey);
  const [slipKey] = useState(createAttemptKey);

  const send = async (draft: MoneyInDraft): Promise<{ paymentId: string | null; recorded: boolean }> => {
    const amount = minorToDecimal(draft.minor, draft.currency);
    const { kind, currency } = draft;
    const business = kind === 'FROM_BUSINESS' ? draft.business : null;
    const payer = business ? '' : draft.payer.trim();
    if (draft.repeats && kind) {
      const today = todayInZone(profile.timezone);
      const month = today.slice(0, 7);
      const body: Schemas['NewRegularItem'] = {
        kind: business ? 'PAY_YOURSELF' : 'INCOME',
        name: business?.name ?? (payer || null),
        currency,
        amount,
        intervalMonths: 1,
        startMonth: month,
        moneyKind: kind,
        payDay: draft.payDay,
        ...(business ? { businessId: business.id } : {}),
      };
      // One key for the item across retries of this drawer: a failed answer never adds it twice.
      const { item } = await api.addRegularItem(profile.id, body, attempt.keyFor(body));
      if (payDateIn(draft.payDay, month) > today) return { paymentId: null, recorded: false };
      const read = await api.regularItems(profile.id);
      const question = read.questions?.find((q) => q.itemId === item.id && q.month === month);
      if (!question || question.statement) return { paymentId: null, recorded: false };
      const { answer } = await api.answerRegularMonth(profile.id, item.id, month, { answer: 'RECEIVED' }, `${attempt.keyFor(body)}:month`);
      return { paymentId: answer?.paymentId ?? null, recorded: true };
    }
    if (business) {
      const body = { businessId: business.id, amount, currency, occurredOn: draft.date };
      await api.payYourself(profile.id, body, attempt.keyFor(body));
      return { paymentId: null, recorded: true };
    }
    const body: Schemas['CreateIncomeRequest'] = { kind: 'received', amount, currency, occurredOn: draft.date, ...(kind ? { moneyKind: kind } : {}), ...(payer ? { payer } : {}) };
    const saved = await api.createIncome(profile.id, body, attempt.keyFor(body));
    return { paymentId: saved.id, recorded: true };
  };

  /** True when the money or the regular amount was saved; a payslip that didn't upload says so and keeps the rest. */
  const save = async (draft: MoneyInDraft): Promise<boolean> => {
    let ok = false;
    await run(async () => {
      try {
        const { paymentId, recorded } = await send(draft);
        attempt.succeeded();
        ok = true;
        trackMoneyInSaved(draft.kind, draft.repeats);
        toast(recorded ? t('hosted.income.saved.receivedNoClient', { amount: isolateAmount(formatDecimal(minorToDecimal(draft.minor, draft.currency), draft.currency, language)) }) : t('hosted.moneyIn.saved'), { tone: 'info' });
        if (draft.payslip && paymentId && draft.kind === 'SALARY') {
          await attachPayslip(profile.id, paymentId, draft.payslip, slipKey.keyFor([paymentId, draft.payslip.name, draft.payslip.size])).catch(() => toast(t('hosted.linkedDocs.uploadFailed')));
        }
        await refresh();
      } catch (error) {
        toast(t(moneyInErrorKey(error)));
      }
    });
    return ok;
  };

  return { busy, save };
}

/** The question's item: its kind and who it is from. */
export const itemOf = (items: readonly RegularItem[], question: Pick<RegularQuestion, 'itemId'>): RegularItem | undefined => items.find((i) => i.id === question.itemId);

/** The due questions of this You; empty wherever money in is off. */
export function useMoneyQuestions(profile: HostedProfile) {
  const on = useMoneyInOn(profile);
  const read = useRegularItems(profile.id, on);
  return { on, items: read.data?.items ?? [], questions: on ? (read.data?.questions ?? []) : [] };
}

/** Today's month of this You, in its own zone. */
export const monthOfToday = (profile: HostedProfile) => todayInZone(profile.timezone).slice(0, 7);
