import { ChequeLink } from '../pages/cheques/ChequeLink';
import { RecordQuestionSection } from '../inquiries/RecordQuestionSection';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { BrandLoader } from '../../components/brand/BrandLoader';
import { useLanguage } from '../../lib/i18n/core';
import { isolate, isolateAmount } from '../../lib/utils';
import { ApiError, type HostedProfile, type Payment, type Receivable } from '../api/client';
import { canCreditOwed, canOpenOwed, canOpenPayment, canRedateOwed, canRedatePayment, canReversePayment, canSetWithholding, cancelledRest, hasCredits, isSettleable } from '../data/incomeAffordances';
import { StatusBadge } from '../pages/views/shared';
import { isZeroDecimal } from '../format/DecimalAmount';
import { usePayment, usePaymentsForEntry, useReceivable, useReceivableCredits, useRedateOwed, useRedatePayment } from '../data/incomeQueries';
import { useCustomerDirectory, useProjectDirectory } from '../data/queries';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay, formatInstant, moneyDateCeiling, moneyDateFloor, owedDefaultDueDate, todayInZone } from '../format/dates';
import { backingLine } from '../data/incomeBacking';
import { useBusinessTerms } from '../i18n/BusinessTerms';
import { usePortalNav } from '../session/features';
import { profileKey } from '../session/me';
import { useTakesWithholding } from '../data/withholdingQueries';
import { WithholdingPane } from './WithholdingPane';
import { CorrectionPane, type CorrectionMode } from './CorrectionPane';
import { Drawer } from './Drawer';
import { MoneyKindSection } from './moneyIn/MoneyKindSection';
import { useMoneyInOn } from '../data/moneyIn';
import { mapRedateError } from './incomeApiErrors';
import { Empty, Unreachable } from './QueryView';
import { useToast } from './Toast';
import { OfficeWriterLine } from './OfficeWriterLine';
import { DateInput } from '../../components/ui/DateInput';
import { useRefusalText } from './pausedRefusal';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { closedMonthOf } from '../data/closeRules';
import { AddedLine } from './AddedLine';

/**
 * MUT-224: change the date of an Owed entry (`?income=`, PATCH /v1/income/{id}) or of a payment the person recorded
 * (`?payment=`, PATCH /v1/payments/{id}). Date only: everything else is shown, not editable (MUT-223 decisions).
 *
 *   open ─▶ read the record fresh (its version goes in If-Match; never a create response, ADR-083)
 *   save ─▶ PATCH at that version
 *     ├─ 200 ─▶ lists, summaries and the record refetch ─▶ close
 *     ├─ 409 ─▶ re-read ─▶ the form refills on the new version ─▶ "changed elsewhere", stays open (MUT-221's lesson)
 *     ├─ 422 ─▶ inline under the date
 *     └─ 404 ─▶ re-read ─▶ "no longer available"
 *
 * A record the server would refuse (undone, someone else's, Malafat's) shows "no longer available" instead of a form,
 * whether a stale link opened it or it changed while open: GET still answers 200 there, only the PATCH says 404.
 *
 * MUT-453: the same drawer is where money is corrected. A payment a person recorded offers Reverse payment, an Owed
 * entry with something left Reduce amount owed and Cancel (CorrectionPane). A partner's row on a shared profile opens
 * too, with its date read-only, and a reversed payment or a credited entry opens to show what happened to it.
 */

export type RedateKind = 'owed' | 'payment';

export interface RedateDrawerProps {
  kind: RedateKind;
  profile: HostedProfile;
  id: string;
  /** The signed-in user: only their own captures can be re-dated (the server's isOwnCapture). */
  userId: string;
  onClose: () => void;
  /** A settled entry's payment line opens that payment's drawer (eng review R4). */
  onOpenPayment: (paymentId: string) => void;
  /** When the client's payments didn't fit one page, the drawer links to them instead (R4). */
  /** MUT-1777: the office reading its own work in a client's book: the writer line says "Added" whoever made the row. */
  officeView?: boolean;
  /** MUT-1662 (wireframe option B): the owed item's footer, Record payment (solid) and Won't be paid (secondary); absent where the profile can't settle. */
  onRecordPayment?: (receivableId: string) => void;
  /** Absent where the profile can't write off or WRITE_OFF is off. */
  onWriteOff?: (receivableId: string) => void;
  /** MUT-2387: Issue or Attach for an entry no document stands for. */
  documentAction?: React.ReactNode;
}

const FORM_ID = 'hosted-redate-form';
export function RedateDrawer({ kind, profile, id, userId, onClose, onOpenPayment, officeView = false, onRecordPayment, onWriteOff, documentAction }: RedateDrawerProps) {
  const { t } = useLanguage();
  // Both are called every render (rules of hooks); `enabled` runs only the one this kind needs.
  const owed = useReceivable(profile.id, id, kind === 'owed');
  const paid = usePayment(profile.id, id, kind === 'payment');
  const loaded = kind === 'owed' ? owed : paid;
  const nav = usePortalNav();
  const title = t(kind === 'owed' ? 'hosted.redate.owedTitle' : 'hosted.redate.paymentTitle');

  const goneDrawer = (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
      <Empty title={t('hosted.redate.gone')} />
    </Drawer>
  );
  if (loaded.isError) {
    // Not QueryView, which reads any 404 as a lost profile (TD-123): a deleted or undone row says so calmly.
    const gone = loaded.error instanceof ApiError && (loaded.error.status === 404 || loaded.error.code === 'NOT_FOUND');
    if (gone) return goneDrawer;
    return (
      <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
        <Unreachable onRetry={() => void loaded.refetch()} />
      </Drawer>
    );
  }
  if (!loaded.data) {
    return (
      <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
        <div className="loading loading--section">
          <BrandLoader size={40} />
        </div>
      </Drawer>
    );
  }
  const record = loaded.data;
  // MUT-2553: with the sidebar on, an invoice's own Owed opens too (Record payment, Won't be paid); its date and amount stay the document's.
  const invoiced = nav && kind === 'owed' && (record as Receivable).origin === 'ISSUED_DOCUMENT' && (record as Receivable).status !== 'VOID';
  const opens = invoiced || (kind === 'owed' ? canOpenOwed(profile, record as Receivable, userId) : canOpenPayment(profile, record as Payment, userId));
  if (!opens) return goneDrawer;
  const dateEditable = kind === 'owed' ? canRedateOwed(profile, record as Receivable, userId) : canRedatePayment(profile, record as Payment, userId);
  const corrections: CorrectionMode[] =
    kind === 'owed' ? (canCreditOwed(profile, record as Receivable) ? ['reduce', 'cancel'] : []) : canReversePayment(profile, record as Payment) ? ['reverse'] : [];
  return (
    <RedateForm
      kind={kind}
      profile={profile}
      record={record}
      title={dateEditable ? title : t(kind === 'owed' ? 'hosted.correct.owedTitle' : 'hosted.correct.paymentTitle')}
      dateEditable={dateEditable}
      corrections={corrections}
      onReread={() => void loaded.refetch()}
      onClose={onClose}
      onOpenPayment={onOpenPayment}
     
      officeView={officeView}
      meUserId={userId}
      documentAction={documentAction}
      onRecordPayment={onRecordPayment}
      onWriteOff={onWriteOff}
    />
  );
}

interface RedateFormProps extends Omit<RedateDrawerProps, 'id' | 'userId'> {
  meUserId: string;
  record: Receivable | Payment;
  title: string;
  /** MUT-453: false on a row someone else recorded, or a reversed payment: the date is shown, not editable. */
  dateEditable: boolean;
  /** MUT-453: the corrections this row offers, in order. */
  corrections: CorrectionMode[];
  onReread: () => void;
}

function dateOf(kind: RedateKind, record: Receivable | Payment): string {
  return kind === 'owed' ? (record as Receivable).postingDate : (record as Payment).receivedOn;
}

function RedateForm({ kind, profile, record, title, dateEditable, corrections, onReread, onClose, onOpenPayment, officeView = false, meUserId, onRecordPayment, onWriteOff, documentAction }: RedateFormProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const refusalText = useRefusalText();
  const queryClient = useQueryClient();
  const redateOwed = useRedateOwed(profile.id);
  const redatePayment = useRedatePayment(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const moneyIn = useMoneyInOn(profile);
  const today = todayInZone(profile.timezone);
  const floor = moneyDateFloor(today);
  // MUT-392: an Owed may move ahead, up to the ten-year ceiling; a payment's money has moved, so it stops at today.
  const max = kind === 'owed' ? moneyDateCeiling(today) : today;
  const loadedDate = dateOf(kind, record);

  const [date, setDate] = useState(loadedDate);
  const [seen, setSeen] = useState({ version: record.version, date: loadedDate });
  const [refillOnReread, setRefillOnReread] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<CorrectionMode | 'withholding' | null>(null);
  const takesWithholding = useTakesWithholding(profile);
  // A new version refills the date after a 409's re-read, or when nothing was typed; a background refetch never
  // replaces what the person typed (it then saves at the new version). Adjusted during render, not in an effect.
  if (record.version !== seen.version) {
    const untouched = date === seen.date;
    setSeen({ version: record.version, date: loadedDate });
    if (refillOnReread || untouched) {
      setDate(loadedDate);
      setDateError(null);
      setRefillOnReread(false);
    }
  }
  // A save that answers after the drawer closed must not close (or toast over) whatever is open by then.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const receivable = kind === 'owed' ? (record as Receivable) : null;
  const pay = kind === 'payment' ? (record as Payment) : null;
  const customerId = receivable?.customerId ?? pay?.customerId ?? null;
  const client = customerId ? customers.data?.get(customerId)?.name : undefined;
  const projectId = receivable?.projectId ?? pay?.projectId ?? null;
  const matter = projectId ? projects.data?.get(projectId)?.name : undefined;
  const money = (value: string) => isolateAmount(formatDecimal(value, record.currency, language));
  const amount = receivable ? receivable.gross : pay!.amount;
  const saving = redateOwed.isPending || redatePayment.isPending;
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  // MUT-2077: the two facts (the amount's document, where its money stands), on a business profile with the business words.
  const businessTerms = useBusinessTerms(profile);
  const backing = businessTerms ? backingLine(receivable ? receivable.backing : pay!.backing, t) : null;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!date) return setDateError(t('hosted.redate.dateRequired'));
    if (date > max) return setDateError(t(kind === 'owed' ? 'hosted.income.errors.dateTooFar' : 'hosted.income.errors.dateFuture'));
    // An entry already older than the floor may be opened and closed again; only a new date must clear it.
    if (date === loadedDate) return onClose();
    if (date < floor) return setDateError(t('hosted.income.errors.dateTooOld'));
    setDateError(null);
    setClosedMonth(null);
    try {
      if (kind === 'owed') await redateOwed.mutateAsync({ receivableId: record.id, occurredOn: date, version: record.version });
      else await redatePayment.mutateAsync({ paymentId: record.id, receivedOn: date, version: record.version });
      if (mounted.current) onClose();
    } catch (error) {
      if (!mounted.current) return;
      const closed = closedMonthOf(error);
      if (closed) return setClosedMonth(closed);
      const mapped = mapRedateError(error, kind);
      if (mapped.fields[0]) setDateError(t(mapped.fields[0].key));
      if (mapped.toast) showToast(refusalText(mapped.toast));
      if (mapped.reread) setRefillOnReread(true);
      if (mapped.reread) void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, kind === 'owed' ? 'receivable' : 'payment', record.id) });
    }
  };

  const setsWithholding = takesWithholding && pay !== null && canSetWithholding(profile, pay);
  const withheldLine = pay?.withheld && !isZeroDecimal(pay.withheld) ? `${t('hosted.withholding.withheld')}: ${money(pay.withheld)}` : null;
  const context = receivable
    ? [client ?? '—', matter ?? '—', money(amount)]
    : [t('hosted.redate.number', { number: isolate(pay!.number) }), (moneyIn && pay!.payer ? isolate(pay!.payer) : client) ?? '—', money(amount)];

  if (correcting === 'withholding' && pay) return <WithholdingPane profile={profile} payment={pay} onBack={() => setCorrecting(null)} onDone={onClose} onReread={onReread} />;
  if (correcting && correcting !== 'withholding') {
    return <CorrectionPane mode={correcting} profile={profile} record={record} onBack={() => setCorrecting(null)} onDone={onClose} onReread={onReread} />;
  }

  // MUT-1662 (wireframe option B): an open owed item opens with its summary and the two actions; a changed date swaps them for Cancel / Save.
  const openItem = receivable !== null && onRecordPayment !== undefined && isSettleable(receivable, profile);
  const showActions = openItem && date === loadedDate;
  return (
    <Drawer
      title={title}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        showActions && receivable ? (
          <div className="drawer-footer-right">
            {onWriteOff && (
              <Button type="button" variant="secondary" onClick={() => onWriteOff(receivable.id)} data-testid="write-off-open">
                {t('hosted.writeOff.action')}
              </Button>
            )}
            <Button type="button" onClick={() => onRecordPayment?.(receivable.id)} data-testid="record-payment-open">
              {t('hosted.settle.record')}
            </Button>
          </div>
        ) : dateEditable ? (
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={FORM_ID} disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        ) : (
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        )
      }
    >
      {/* MUT-2439, MUT-1564: the question about a Received: the owner's on top, as on an expense. */}
      {pay && <RecordQuestionSection side={officeView ? 'accountant' : 'client'} profileId={profile.id} subject={{ type: 'income_entry', id: pay.id }} facts={{ expense: false, hasFile: false }} place="record" />}
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        {openItem && receivable ? (
          <div className="hp-owed-item" data-testid="owed-item-summary">
            <div>
              <p className="hp-write-off-label">{t('hosted.writeOff.customer')}</p>
              <p className="hp-settle-context">{client ? isolate(client) : '—'}</p>
            </div>
            <div>
              <p className="hp-write-off-amount">{money(receivable.outstanding)}</p>
              <p className="hp-owed-item-meta">
                {receivable.status === 'OVERDUE' && <StatusBadge family="item" status={receivable.status} />}
                <span>
                  {t('hosted.receivables.columns.due')} {formatDay(receivable.dueDate, language)}
                </span>
              </p>
            </div>
            {!isZeroDecimal(receivable.paid) && <p className="hp-settle-note">{t('hosted.writeOff.paidOf', { paid: money(receivable.paid), total: money(receivable.gross) })}</p>}
          </div>
        ) : (
          <p className="hp-settle-context">{context.join(' · ')}</p>
        )}
        {withheldLine && (
          <p className="hp-settle-note" data-testid="payment-withheld">
            {withheldLine}
          </p>
        )}
        {backing && (
          <p className="hp-settle-note" data-testid="backing-line">
            {backing}
          </p>
        )}
        {/* MUT-1793: the due date stays a fact once the Owed is paid (an open one says it above), and when it entered the app. */}
        {receivable && !openItem && (
          <p className="hp-settle-context" data-testid="entry-due">
            {t('hosted.dates.due', { date: formatDay(receivable.dueDate, language) })}
          </p>
        )}
        <AddedLine at={receivable ? receivable.postedAt : pay!.createdAt} date={loadedDate} timeZone={profile.timezone} />
        {pay?.cheque && <ChequeLink profile={profile} cheque={pay.cheque} />}
        {/* MUT-1777: «Added by ‹office›» for a row the accountant's office wrote or amended */}
        <OfficeWriterLine createdBy={record.createdBy} createdByUserId={receivable ? receivable.capturedByUserId : (pay!.capturedBy?.userId ?? null)} meUserId={meUserId} officeView={officeView} at={pay?.createdAt} />
        {pay?.status === 'REVERSED' && (
          <p className="hp-settle-note">
            {t('hosted.correct.reversedLine', { date: formatInstant(pay.reversedAt, language), reason: pay.reversalReason ?? '—' })}
          </p>
        )}
        {!dateEditable && (
          <p className="hp-settle-note">
            {t(kind === 'owed' ? 'hosted.redate.date' : 'hosted.redate.receivedOn')}: {formatDay(loadedDate, language)}
          </p>
        )}
        {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
        {receivable && cancelledRest(receivable) && (
          <p className="hp-settle-note" data-testid="owed-rest-cancelled">
            {t('hosted.correct.restCancelled', { amount: isolateAmount(formatDecimal(receivable.credited, receivable.currency, language)) })}
          </p>
        )}
        <div className="form-group" hidden={!dateEditable}>
          <label className="form-label" htmlFor="hosted-redate-date">
            {t(kind === 'owed' ? 'hosted.redate.date' : 'hosted.redate.receivedOn')}
          </label>
          <DateInput
            id="hosted-redate-date"
            className="input"
            min={floor}
            max={max}
            value={date}
            aria-invalid={Boolean(dateError)}
            onChange={(event) => {
              setDate(event.target.value);
              setDateError(null);
            }}
          />
          {dateError && <p className="form-error">{dateError}</p>}
        </div>
        {moneyIn && pay && pay.status === 'POSTED' && <MoneyKindSection profile={profile} payment={pay} />}
        {receivable && dateEditable && <DueNote dueDate={receivable.dueDate} date={date} />}
        {receivable && <EntryPayments profile={profile} receivable={receivable} onOpenPayment={onOpenPayment} />}
        {receivable && hasCredits(receivable) && <EntryCredits profile={profile} receivable={receivable} />}
        {documentAction}
        {(corrections.length > 0 || setsWithholding) && (
          <section className="hp-correct-actions" aria-label={t('hosted.correct.actions')}>
            {setsWithholding && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setCorrecting('withholding')}>
                {t('hosted.withholding.label')}
              </Button>
            )}
            {corrections.map((mode) => (
              <Button key={mode} type="button" variant="secondary" size="sm" onClick={() => setCorrecting(mode)}>
                {t(`hosted.correct.${mode}`)}
              </Button>
            ))}
          </section>
        )}
      </form>
    </Drawer>
  );
}

/**
 * The due date after this re-date, as the server will store it: kept, unless the new date passes it (MUT-392 D3),
 * then the 15th of the month after the new date.
 */
function DueNote({ dueDate, date }: { dueDate: string; date: string }) {
  const { t, language } = useLanguage();
  // ISO calendar dates order lexically; an empty or partly typed date keeps the stored one.
  const moves = /^\d{4}-\d{2}-\d{2}$/.test(date) && date > dueDate;
  const shown = moves ? owedDefaultDueDate(date) : dueDate;
  return <p className="hp-settle-note">{t(moves ? 'hosted.redate.dueMoves' : 'hosted.redate.dueStays', { date: formatDay(shown, language) })}</p>;
}

/** Eng review R4: the payments applied to a settled or part-paid entry, each opening its own re-date drawer. */
function EntryPayments({
  profile,
  receivable,
  onOpenPayment,
 
}: {
  profile: HostedProfile;
  receivable: Receivable;
  onOpenPayment: (paymentId: string) => void;
}) {
  const { t, language } = useLanguage();
  const entryPayments = usePaymentsForEntry(profile.id, receivable.id, true);
  if (!entryPayments.data || entryPayments.data.length === 0) return null;
  const payments = entryPayments.data;
  return (
    <section className="hp-redate-payments" aria-labelledby="hosted-redate-payments">
      <h3 id="hosted-redate-payments" className="form-label">
        {t('hosted.redate.payments')}
      </h3>
      <ul className="hp-redate-payment-list">
        {payments.map((p) => (
          <li key={p.id}>
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenPayment(p.id)}>
              {t('hosted.redate.paymentLine', { date: formatDay(p.receivedOn, language), amount: isolateAmount(formatDecimal(p.amount, p.currency, language)) })}
            </Button>
            {p.status === 'REVERSED' && (
              <p className="hp-settle-note">{t('hosted.correct.reversedLine', { date: formatInstant(p.reversedAt, language), reason: p.reversalReason ?? '—' })}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** MUT-453: what was credited off an Owed entry (reduced or cancelled), newest first, with the reason given. */
function EntryCredits({ profile, receivable }: { profile: HostedProfile; receivable: Receivable }) {
  const { t, language } = useLanguage();
  const credits = useReceivableCredits(profile.id, receivable.id, true);
  if (!credits.data || credits.data.credits.length === 0) return null;
  return (
    <section className="hp-redate-payments" aria-labelledby="hosted-entry-credits">
      <h3 id="hosted-entry-credits" className="form-label">
        {t('hosted.correct.credits')}
      </h3>
      <ul className="hp-redate-payment-list">
        {credits.data.credits.map((c) => (
          <li key={c.id} className="hp-settle-note">
            {t('hosted.correct.creditLine', { date: formatDay(c.effectiveDate, language), amount: isolateAmount(formatDecimal(c.amount, receivable.currency, language)), reason: c.reason })}
          </li>
        ))}
      </ul>
    </section>
  );
}
