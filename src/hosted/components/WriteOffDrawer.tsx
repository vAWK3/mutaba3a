import { useState, type FormEvent } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { isolate, isolateAmount } from '../../lib/utils';
import { Badge } from '../../components/ui/Badge';
import { TaxInvoiceIcon } from '../../components/icons/generated';
import { DateInput } from '../../components/ui/DateInput';
import type { HostedProfile, Receivable } from '../api/client';
import { trackWriteOff, trackWriteOffUndone } from '../analytics/writeOff';
import { useAttemptKey } from '../data/attemptKey';
import { useCustomerDirectory } from '../data/queries';
import { useUndoWriteOff, useWriteOff } from '../data/writeOffQueries';
import { useReceivable } from '../data/incomeQueries';
import { isSettleable } from '../data/incomeAffordances';
import { formatDecimal, isZeroDecimal } from '../format/DecimalAmount';
import { todayInZone } from '../format/dates';
import { Drawer } from './Drawer';
import { Empty, QueryView, Skeleton } from './QueryView';
import { SettleFooter } from './SettleFields';
import { useToast } from './Toast';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { closedMonthOf } from '../data/closeRules';

/**
 * MUT-1662 (option B, wireframe): Won't be paid, the screen behind the owed item drawer's action. The customer, "To write
 * off" and the unpaid rest big (the server writes off what is left at that moment), "Paid X of Y", a date (today, never
 * later) and an optional reason; an issued tax invoice shows as a butter badge, since the write-off touches no document
 * (and the accountant desk and Books check flag it). Footer: Cancel and Write off {amount}. A toast with Undo follows.
 */
export interface WriteOffDrawerProps {
  profile: HostedProfile;
  receivableId: string;
  onClose: () => void;
}

const FORM_ID = 'hosted-write-off-form';

/** What is left to write off: an open Owed with an outstanding amount. */
const isWritable = (r: Receivable, profile: HostedProfile) => isSettleable(r, profile) && !r.writtenOff && !isZeroDecimal(r.outstanding);

export function WriteOffDrawer({ profile, receivableId, onClose }: WriteOffDrawerProps) {
  const { t, language } = useLanguage();
  const query = useReceivable(profile.id, receivableId);
  const write = useWriteOff(profile.id);
  const nothing = <Empty title={t('hosted.settle.nothingLeft')} />;
  const receivable = query.data;
  return (
    <Drawer
      title={t('hosted.writeOff.action')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={<SettleFooter formId={FORM_ID} onCancel={onClose} disabled={!receivable || !isWritable(receivable, profile)} saving={write.isPending} label={receivable ? t('hosted.writeOff.confirm', { amount: isolateAmount(formatDecimal(receivable.outstanding, receivable.currency, language)) }) : t('hosted.writeOff.action')} />}
    >
      <QueryView queries={[query]} data={receivable} isEmpty={(r) => !isWritable(r, profile)} loading={<Skeleton />} empty={nothing} notFound={nothing}>
        {(r) => <WriteOffForm key={r.id} profile={profile} receivable={r} onDone={onClose} />}
      </QueryView>
    </Drawer>
  );
}

function WriteOffForm({ profile, receivable, onDone }: { profile: HostedProfile; receivable: Receivable; onDone: () => void }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const attempt = useAttemptKey();
  const write = useWriteOff(profile.id);
  const undo = useUndoWriteOff(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const today = todayInZone(profile.timezone);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const client = customers.data?.get(receivable.customerId)?.name;
  const money = (value: string) => isolateAmount(formatDecimal(value, receivable.currency, language));
  const paid = !isZeroDecimal(receivable.paid);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (write.isPending) return;
    if (!date || date > today) return setError(t('hosted.income.errors.dateFuture'));
    setError(null);
    setClosedMonth(null);
    try {
      const body = { receivableId: receivable.id, date, reason, idempotencyKey: attempt.keyFor({ date, reason }) };
      const result = await write.mutateAsync(body);
      attempt.succeeded();
      trackWriteOff(result.taxInvoice !== null, !isZeroDecimal(receivable.paid) || !isZeroDecimal(receivable.credited));
      toast(t('hosted.writeOff.done', { amount: money(receivable.outstanding) }), {
        tone: 'info',
        action: {
          label: t('hosted.writeOff.undo'),
          onAction: () => undo.mutate({ receivableId: receivable.id, idempotencyKey: crypto.randomUUID() }, { onSuccess: () => trackWriteOffUndone('undo'), onError: () => toast(t('hosted.writeOff.failed')) }),
        },
      });
      onDone();
    } catch (failure) {
      const closed = closedMonthOf(failure);
      if (closed) return setClosedMonth(closed);
      setError(t('hosted.writeOff.failed'));
    }
  };

  return (
    <form id={FORM_ID} onSubmit={onSubmit} noValidate data-testid="write-off-form">
      <div className="form-group">
        <p className="hp-settle-context">{client ? isolate(client) : '—'}</p>
        <p className="hp-write-off-label">{t('hosted.writeOff.rest')}</p>
        <p className="hp-write-off-amount" data-testid="write-off-rest">
          {money(receivable.outstanding)}
        </p>
        {paid && <p className="hp-settle-note">{t('hosted.writeOff.paidOf', { paid: money(receivable.paid), total: money(receivable.gross) })}</p>}
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="hosted-write-off-date">
          {t('hosted.writeOff.date')}
        </label>
        <DateInput id="hosted-write-off-date" className="input" max={today} value={date} onChange={(event) => setDate(event.target.value)} />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="hosted-write-off-reason">
          {t('hosted.writeOff.reason')}
        </label>
        <input id="hosted-write-off-reason" type="text" className="input" maxLength={500} autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
      </div>
      {receivable.taxInvoiceNumber != null && (
        <Badge variant="warning" data-testid="write-off-invoiced">
          <TaxInvoiceIcon size={16} />
          {t('hosted.writeOff.taxInvoiceIssued', { number: String(receivable.taxInvoiceNumber) })}
        </Badge>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
    </form>
  );
}
