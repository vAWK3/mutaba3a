import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type BillDetail, type HostedProfile } from '../../api/client';
import type { BillPane } from '../../data/filters';
import { useBill, useDeleteBill } from '../../data/billQueries';
import { billTone } from '../../data/billRules';
import { basisPointsToPercent } from '../../lib/expenseVat';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { Drawer } from '../Drawer';
import { ErrorIcon } from '../../../components/icons/generated';
import { InPlaceConfirm, useConfirmStep } from '../InPlaceConfirm';
import { Scene } from '../Scene';
import { useToast } from '../Toast';
import { billRefusal } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';
import { BillAmounts } from './BillAmounts';
import { BillEditPane } from './BillEditPane';
import { BillPaymentRow } from './BillPaymentRow';
import { useBillPaymentCheques, useChequesOn } from '../../data/chequeQueries';
import { BillPayPane } from './BillPayPane';
import { BillCreditPane } from './BillCreditPane';
import { CreditLineRow } from '../credits/CreditLineRow';
import { CreditNoteIcon } from '../../../components/icons/generated';
import { useSupplierCreditsOn } from '../../data/supplierCreditQueries';
import { BillStatePill } from './BillStatePill';
import { LinkedPapers } from '../linked/LinkedPapers';
import { paperRowOf, waitingPayments, type LinkedRowModel } from '../../data/linkedPapers';
import { useLinkedPapersOn } from '../../data/linkedPapersQueries';
import { AddedLine } from '../AddedLine';

/**
 * One bill (MUT-309, S3), `?bill=<id>`. Its panes swap inside this one drawer (DESIGN.md: no drawer on a drawer):
 * details, Record payment (`billPane=pay`, S4), Edit (`billPane=edit`, S5) and Apply credit (`billPane=credit`, MUT-1809). Details: the state pill, Total · Paid ·
 * Left, dates, VAT, the payments (each with Reverse, S6) and the receipt. Delete only while nothing is paid (B308-12).
 * `canWrite` false (a role that reads bills, a lapsed profile) shows everything and offers nothing.
 *
 * After Record payment (Claude Design motion note 2, 2026-11-29): the details say what is left in a polite live region
 * and focus goes back to the drawer title; Left counts to its new value; and once the bill reads as paid the pill turns
 * to "Paid" and the `bill-paid` spot plays above it. The spot plays once per bill: not after Edit and back, and never
 * on a drawer opened later (this drawer's state goes with it).
 */
export interface BillDrawerProps {
  profile: HostedProfile;
  billId: string;
  pane: BillPane | undefined;
  canWrite: boolean;
  /** MUT-361: the lapse gate holds the profile read-only (the drawer's lock note). */
  readOnly: boolean;
  onPane: (pane: BillPane | undefined) => void;
  onClose: () => void;
  onDeleted: (billId: string) => void;
}

export function BillDrawer({ profile, billId, pane, canWrite, readOnly, onPane, onClose, onDeleted }: BillDrawerProps) {
  const { t } = useLanguage();
  const query = useBill(profile.id, billId);
  const [recorded, setRecorded] = useState<string | null>(null);
  /** MUT-1809: the last change that moved Left was a supplier credit, not a payment (what the polite line says). */
  const [byCredit, setByCredit] = useState(false);
  const creditsOn = useSupplierCreditsOn();
  const [paidSpotSpent, setPaidSpotSpent] = useState(false);
  const spendPaidSpot = useCallback(() => setPaidSpotSpent(true), []);
  const reread = () => void query.refetch();

  if (query.isError) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Drawer title={t('hosted.bills.tab')} onClose={onClose} closeLabel={t('common.close')}>
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(gone ? 'hosted.bills.errors.gone' : 'hosted.bills.errors.unreachable')}</span>
        </div>
        {!gone && (
          <Button variant="secondary" size="sm" onClick={reread}>
            {t('hosted.states.unreachable.retry')}
          </Button>
        )}
      </Drawer>
    );
  }
  const bill = query.data;
  if (!bill) {
    return (
      <Drawer title={t('common.loading')} onClose={onClose} closeLabel={t('common.close')}>
        <div className="loading loading--section">
          <BrandLoader size={40} />
        </div>
      </Drawer>
    );
  }

  const open = bill.status === 'OPEN' && /[1-9]/.test(bill.outstanding);
  if (pane === 'pay' && canWrite && open) {
    return (
      <BillPayPane
        profile={profile}
        bill={bill}
        onBack={() => onPane(undefined)}
        onClose={onClose}
        onReread={reread}
        onDone={(left) => {
          setRecorded(left);
          setByCredit(false);
          onPane(undefined);
        }}
      />
    );
  }
  if (pane === 'credit' && canWrite && open && creditsOn) {
    return (
      <BillCreditPane
        profile={profile}
        bill={bill}
        onBack={() => onPane(undefined)}
        onClose={onClose}
        onReread={reread}
        onDone={(left) => {
          setRecorded(left);
          setByCredit(true);
          onPane(undefined);
        }}
      />
    );
  }
  if (pane === 'edit' && canWrite) return <BillEditPane profile={profile} bill={bill} onBack={() => onPane(undefined)} onClose={onClose} onReread={reread} />;
  return (
    <BillDetails
      profile={profile}
      bill={bill}
      canWrite={canWrite}
      readOnly={readOnly}
      open={open}
      recorded={recorded}
      byCredit={byCredit}
      creditsOn={creditsOn}
      paidSpotSpent={paidSpotSpent}
      onPaidSpot={spendPaidSpot}
      onPane={onPane}
      onClose={onClose}
      onDeleted={onDeleted}
      onReread={reread}
    />
  );
}

interface BillDetailsProps {
  profile: HostedProfile;
  bill: BillDetail;
  canWrite: boolean;
  readOnly: boolean;
  open: boolean;
  recorded: string | null;
  byCredit: boolean;
  creditsOn: boolean;
  /** The bill-paid spot already played in this drawer. */
  paidSpotSpent: boolean;
  onPaidSpot: () => void;
  onPane: (pane: BillPane | undefined) => void;
  onClose: () => void;
  onDeleted: (billId: string) => void;
  onReread: () => void;
}

function BillDetails({ profile, bill, canWrite, readOnly, open, recorded, byCredit, creditsOn, paidSpotSpent, onPaidSpot, onPane, onClose, onDeleted, onReread }: BillDetailsProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const remove = useDeleteBill(profile.id);
  const { open: confirming, ask, cancel, triggerRef: deleteTriggerRef } = useConfirmStep();
  const [banner, setBanner] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const today = todayInZone(profile.timezone);
  const papersOn = useLinkedPapersOn();
  const navigate = useNavigate();
  // MUT-1424: the cheque each CHEQUE payment was paid with (the bill's own read carries none).
  const chequesOn = useChequesOn();
  const withCheques = useBillPaymentCheques(profile.id, bill.id, chequesOn && bill.payments.some((p) => p.method === 'CHEQUE'));
  const chequeOf = (billPaymentId: string) => (withCheques.data ? { ready: true as const, cheque: withCheques.data.get(billPaymentId)?.cheque ?? null, version: withCheques.data.get(billPaymentId)?.version ?? 0 } : { ready: false as const });
  const unpaid = !/[1-9]/.test(bill.paid);
  const amount = formatDecimal(bill.amount, bill.currency, language);
  const justPaid = recorded !== null;
  // MUT-1809: what the supplier has left on credit in this bill's currency (the server names it only while supplier credits are on).
  const creditLeftHere = bill.creditLeft?.find((l) => l.currency === bill.currency && /[1-9]/.test(l.amount))?.amount ?? null;
  const [paidSpot, setPaidSpot] = useState(false);
  if (!paidSpot && justPaid && !paidSpotSpent && billTone(bill, today) === 'paid') setPaidSpot(true);
  useEffect(() => {
    if (paidSpot) onPaidSpot();
  }, [paidSpot, onPaidSpot]);

  // After Record payment, focus goes back to the drawer's title (the BillingDrawer step pattern)
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!justPaid) return;
    const title = head.current?.closest('.drawer')?.querySelector<HTMLElement>('.drawer-title');
    if (!title) return;
    title.tabIndex = -1;
    title.focus();
  }, [justPaid]);

  const handleDelete = async () => {
    setBanner(null);
    setClosedMonth(null);
    try {
      await remove.mutateAsync(bill.id);
      showToast(t('hosted.bills.deleted'), { tone: 'info' });
      onDeleted(bill.id);
    } catch (error) {
      cancel();
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      const refusal = billRefusal(error, 'bill');
      setBanner(refusal.key);
      if (refusal.at === 'banner' && refusal.reread) onReread();
    }
  };

  const footer = !canWrite ? undefined : confirming ? (
    <InPlaceConfirm
      message={t('hosted.bills.delete.confirm', { vendor: bill.vendor, amount })}
      cancelLabel={t('common.cancel')}
      confirmLabel={t('common.delete')}
      busy={remove.isPending}
      onCancel={cancel}
      onConfirm={() => void handleDelete()}
    />
  ) : (
    <>
      <div className="drawer-footer-left">
        {unpaid && (
          <Button ref={deleteTriggerRef} type="button" variant="danger" onClick={ask}>
            {t('common.delete')}
          </Button>
        )}
      </div>
      <div className="drawer-footer-right">
        <Button type="button" variant="secondary" onClick={() => onPane('edit')}>
          {t('hosted.bills.edit.action')}
        </Button>
        {open && (
          <Button type="button" onClick={() => onPane('pay')}>
            {t('hosted.bills.pay.submit')}
          </Button>
        )}
      </div>
    </>
  );

  return (
    <Drawer help="bill-payment" title={bill.vendor} onClose={onClose} closeLabel={t('common.close')} readOnly={readOnly} footer={footer}>
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(banner)}</span>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {recorded !== null ? t(byCredit ? 'hosted.credits.recorded' : 'hosted.bills.pay.recorded', { amount: formatDecimal(recorded, bill.currency, language) }) : ''}
      </p>
      {paidSpot && <Scene name="bill-paid" size={120} motion="bill-paid" className="hp-bill-paid-spot" />}
      <div className="hp-bill-head" ref={head}>
        <BillStatePill bill={bill} today={today} swap={justPaid} />
        {bill.title && (
          <span className="hp-bill-title" dir="auto">
            {bill.title}
          </span>
        )}
      </div>
      <BillAmounts bill={bill} countLeft={justPaid} />
      {canWrite && open && creditsOn && creditLeftHere && (
        <p className="hp-bill-credit-left">
          <span>
            <CreditNoteIcon size={16} /> {t('hosted.credits.creditLeft', { amount: formatDecimal(creditLeftHere, bill.currency, language) })}
          </span>
          <button type="button" className="hp-link-button press" onClick={() => onPane('credit')}>
            {t('hosted.credits.creditLeftApply')}
          </button>
        </p>
      )}
      <dl className="hp-bill-facts">
        <div>
          <dt>{t('hosted.bills.fields.issueDate')}</dt>
          <dd>{formatDay(bill.issueDate, language)}</dd>
        </div>
        <div>
          <dt>{t('hosted.bills.fields.dueDate')}</dt>
          <dd>{formatDay(bill.dueDate, language)}</dd>
        </div>
        {bill.vat && (
          <div>
            <dt>{t('hosted.bills.detail.vat')}</dt>
            <dd>
              <DecimalAmount value={bill.vat.vat} currency={bill.currency} />
              {bill.vat.treatment === 'STANDARD_RATED' ? ` · ${basisPointsToPercent(bill.vat.rateBasisPoints)}%` : ` · ${t(`hosted.expenses.vat.treatments.${bill.vat.treatment}`)}`}
            </dd>
          </div>
        )}
        {bill.reference && (
          <div>
            <dt>{t('hosted.bills.fields.reference')}</dt>
            <dd>
              <bdi dir="ltr">{bill.reference}</bdi>
            </dd>
          </div>
        )}
        {bill.notes && (
          <div>
            <dt>{t('hosted.bills.fields.notes')}</dt>
            <dd dir="auto">{bill.notes}</dd>
          </div>
        )}
      </dl>
      <AddedLine at={bill.createdAt} date={bill.issueDate} timeZone={profile.timezone} />
      {bill.payments.length > 0 && (
        <section className="hp-bill-section">
          <h3 id={`bill-payments-${bill.id}`}>{t('hosted.bills.detail.payments')}</h3>
          <ul className="hp-bill-payments" aria-labelledby={`bill-payments-${bill.id}`}>
            {bill.payments.map((payment) => (
              <BillPaymentRow key={payment.billPaymentId} profile={profile} payment={payment} currency={bill.currency} canWrite={canWrite} onReversed={onReread} onReread={onReread} {...(chequesOn ? { cheques: chequeOf(payment.billPaymentId) } : {})} />
            ))}
          </ul>
        </section>
      )}
      {bill.credits && bill.credits.length > 0 && (
        <section className="hp-bill-section">
          <h3 id={`bill-credits-${bill.id}`}>{t('hosted.credits.section')}</h3>
          <ul className="hp-bill-payments" aria-labelledby={`bill-credits-${bill.id}`}>
            {bill.credits.map((line) => (
              <CreditLineRow key={line.id} profileId={profile.id} line={line} currency={bill.currency} target="bill" canWrite={canWrite} onRemoved={onReread} />
            ))}
          </ul>
        </section>
      )}
      {papersOn && bill.linked ? (
        <LinkedPapers
          profileId={profile.id}
          target={{ type: 'bill', id: bill.id }}
          rows={bill.linked.map((item) => paperRowOf(item.source, item))}
          context={{ creditsOn, billOpen: open, waiting: waitingPayments(bill), expenseNeedsReceipt: false }}
          canWrite={canWrite}
          onOpenMoney={(row: LinkedRowModel) => row.fileId && void navigate({ to: `/p/${profile.id}/expenses/receipts/${row.fileId}` as never })}
          onApply={() => onPane('credit')}
          onReread={onReread}
        />
      ) : bill.receipts.length > 0 ? (
        <section className="hp-bill-section">
          <h3>{t('hosted.bills.detail.receipt')}</h3>
          <ul className="hp-bill-receipts">
            {bill.receipts.map((receipt) => (
              <li key={receipt.id}>
                <span dir="auto">{receipt.filename}</span>
                <Link to={`/p/${profile.id}/expenses/receipts/${receipt.id}`} className="hp-link-button press">
                  {t('hosted.bills.detail.openReceipt')}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Drawer>
  );
}
