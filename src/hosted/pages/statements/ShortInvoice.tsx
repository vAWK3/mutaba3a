import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, type HostedProfile, type StatementRead } from '../../api/client';
import { ClosedMonthNotice } from '../../components/ClosedMonthNotice';
import { mapSettleError } from '../../components/incomeApiErrors';
import type { ShortfallAnswer } from '../../components/ShortfallQuestion';
import { useToast } from '../../components/Toast';
import { useRefusalText } from '../../components/pausedRefusal';
import { useAttemptKey, wasRefused } from '../../data/attemptKey';
import { daysBetween } from '../../data/billRules';
import { closedMonthOf } from '../../data/closeRules';
import { incomeAffordancesFor, workableOrigins } from '../../data/incomeAffordances';
import { useOpenEntriesFor, useSettleReceivable } from '../../data/incomeQueries';
import { useCustomerDirectory } from '../../data/queries';
import { shortEntryFor, type ReviewRow } from '../../data/statementReview';
import { useTakesWithholding } from '../../data/withholdingQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { minorStringToDecimal } from '../../format/minor';
import { useProfile, useWritableFor } from '../../session/me';
import { answerWasLost } from '../auth/setupLink';

/**
 * MUT-2763 (wireframe C): money in from a client that is less than what they owe asks where the rest is, as Record
 * payment does. An answer records the payment on the owed amount at once (the settle every other screen uses) and links
 * the row to it, so Confirm only marks it: nothing is written twice, and Undo leaves the payment as the person's own.
 * Buttons, not radios: an arrow key must never record money.
 *
 * `held` is what the page keeps of an answer that isn't finished, and Confirm waits for it (StatementPage):
 *   - `paid`: saved, and the link to the row was not. The row offers only the link again.
 *   - `lost`: no answer came back, so it may be saved. The row offers only the same answer, sent as it was on the same
 *     key, so the server gives back the payment it made instead of making another.
 */
export type HeldPayment = { kind: 'paid'; paymentId: string } | ({ kind: 'lost'; value: ShortfallAnswer; outstanding: string; short: string } & SettleCall);
type SettleCall = Parameters<ReturnType<typeof useSettleReceivable>['mutateAsync']>[0];

/** The server lists a recorded payment for a row only this near the bank's own day: one further away could not stay linked. */
const LINK_DAYS = 7;

export function ShortInvoice({ row, profile, customerId, read, held, onHeld, onPaid }: { row: ReviewRow; profile: HostedProfile; customerId: string; read: StatementRead; held: HeldPayment | null; onHeld: (held: HeldPayment | null) => void; onPaid: (paymentId: string) => void }) {
  const { t, language } = useLanguage();
  const uploaded = useProfile();
  const canWrite = useWritableFor(profile);
  const showToast = useToast();
  const refusalText = useRefusalText();
  const attempt = useAttemptKey();
  const settle = useSettleReceivable(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  // The day the person gave the row, as Confirm would use it.
  const paidAt = row.choice?.occurredOn ?? row.date;
  const asks = useTakesWithholding(profile) && Math.abs(daysBetween(row.date, paidAt)) <= LINK_DAYS && incomeAffordancesFor(profile, canWrite).canSettle;
  const workable = workableOrigins(profile);
  // An issued document is never settled here, but one of exactly this amount is what the row pays.
  const open = useOpenEntriesFor(profile.id, asks ? customerId : '', row.currency, [...workable, 'ISSUED_DOCUMENT']);
  const entry = asks && open.data ? shortEntryFor(row, open.data.items, workable) : null;
  if (held?.kind === 'paid') {
    return (
      <Button type="button" variant="secondary" size="sm" onClick={() => onPaid(held.paymentId)}>
        {t('hosted.statements.choice.link')}
      </Button>
    );
  }
  const lost = held;
  const asked = lost ?? (entry && { outstanding: entry.receivable.outstanding, short: entry.short });
  if (!asked) return null;
  const money = (value: string) => isolateAmount(formatDecimal(value, row.currency, language));
  const client = customers.data?.get(customerId)?.name;

  const callFor = (value: ShortfallAnswer, owed: NonNullable<typeof entry>): SettleCall => {
    const account = read.paymentAccount?.kind === 'BANK' && uploaded.id === profile.id ? read.paymentAccount.id : null;
    const body = {
      amount: value === 'WITHHELD' ? owed.receivable.outstanding : minorStringToDecimal(row.amountMinor, row.currency),
      paidAt,
      method: 'BANK' as const,
      ...(account ? { paymentAccountId: account } : {}),
      ...(value === 'WITHHELD' ? { withholding: { amount: owed.short } } : {}),
    };
    return { receivableId: owed.receivable.id, body, idempotencyKey: attempt.keyFor({ rowKey: row.rowKey, receivableId: owed.receivable.id, ...body }) };
  };

  const answer = async (value: ShortfallAnswer) => {
    if (settle.isPending) return;
    setClosedMonth(null);
    const call = lost ? { receivableId: lost.receivableId, body: lost.body, idempotencyKey: lost.idempotencyKey } : entry && callFor(value, entry);
    if (!call) return;
    try {
      const result = await settle.mutateAsync(call);
      attempt.succeeded();
      void trackPortal('payment_recorded', { currency: row.currency, entries: 1, surface: 'portal' });
      onPaid(result.payment.id);
    } catch (error) {
      const refused = wasRefused(error);
      if (refused) attempt.succeeded();
      if (!refused && (lost || answerWasLost(error) || (error instanceof ApiError && error.code === 'OPERATION_IN_PROGRESS'))) {
        onHeld({ kind: 'lost', value, ...asked, ...call });
        showToast(t('hosted.income.errors.saveFailed'));
        return;
      }
      if (lost) onHeld(null);
      const closed = closedMonthOf(error);
      if (closed) return setClosedMonth(closed);
      const mapped = mapSettleError(error);
      showToast(mapped.toast ? refusalText(mapped.toast) : t('hosted.income.errors.saveFailed'));
      void open.refetch();
    }
  };

  return (
    <div className="hp-stmt-short" role="group" aria-label={t('hosted.withholding.short', { amount: money(asked.short) })} data-testid="statement-short">
      <strong>{[client ? isolate(client) : null, `${t('hosted.moneyPages.toCollectState')} ${money(asked.outstanding)}`].filter(Boolean).join(' · ')}</strong>
      <span className="hp-stmt-sub">{t('hosted.withholding.short', { amount: money(asked.short) })}</span>
      <span className="hp-stmt-short-actions">
        {lost?.value !== 'OWED' && (
          <Button type="button" variant="secondary" size="sm" disabled={settle.isPending} onClick={() => void answer('WITHHELD')}>
            {t('hosted.withholding.withheld')}
          </Button>
        )}
        {lost?.value !== 'WITHHELD' && (
          <Button type="button" variant="secondary" size="sm" disabled={settle.isPending} onClick={() => void answer('OWED')}>
            {t('hosted.withholding.still')}
          </Button>
        )}
      </span>
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
    </div>
  );
}
