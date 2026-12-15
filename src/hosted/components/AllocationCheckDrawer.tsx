import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { type AllocationCheck, type ExpenseReceipt, type HostedProfile } from '../api/client';
import { trackAllocationChecked, type AllocationTrigger } from '../analytics/allocationAnalytics';
import { allocationRefusalOf, useAllocationCheck } from '../data/allocationCheckQueries';
import { RECEIPT_MIME_TYPES, checkReceiptFile } from '../data/receiptFileRules';
import { uploadErrorOf, useReceipt, useUploadReceipts } from '../data/receiptQueries';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { minorStringToDecimal } from '../format/minor';
import { fillFromCheck, type AllocationExpected, type AllocationInvoice } from '../lib/allocationFill';
import { fieldsText } from '../lib/allocationProblem';
import { Drawer } from './Drawer';
import { emptyExpenseValues } from './expenseForm/useHostedExpenseForm';
import { handOverExpensePrefill } from './expenseForm/expensePrefill';
import { useToast } from './Toast';

/**
 * MUT-574 (option C, ADR-622): Check an allocation number, the ✦ row's drawer over Expenses (`?allocationCheck=1`). It
 * opens on the number field with Check, and "Upload the invoice" beside it: the file goes to the receipts library, the
 * reader's allocation number fills the field and the check runs against the scan's sum and date. The answer is a
 * compact card; a problem is one line. "Add as expense" closes this drawer and opens the new-expense drawer filled.
 * Never a "checked" chip; no explainer text.
 */
export interface AllocationCheckDrawerProps {
  profile: HostedProfile;
  onClose: () => void;
  /** Close this drawer and open the new-expense drawer (the hand-over is already waiting). */
  onAddAsExpense: () => void;
}

/** What the invoice scan read, for the compare and for the "which amount" question. */
interface ScanRead {
  receiptId: string;
  amountMinor: string | null;
  registrationNo: string | null;
  vendorName: string | null;
}

export function AllocationCheckDrawer({ profile, onClose, onAddAsExpense }: AllocationCheckDrawerProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<AllocationCheck | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [noNumber, setNoNumber] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanRead | null>(null);
  const [asking, setAsking] = useState(false);
  const check = useAllocationCheck(profile.id);
  const uploads = useUploadReceipts(profile.id);

  useEffect(() => inputRef.current?.focus(), []);

  const reset = () => {
    setAnswer(null);
    setInvalid(false);
    setUnreachable(false);
    setNoNumber(false);
    setAsking(false);
  };

  const goTo = (step: 'taxAuthority' | 'details') => void navigate({ to: `/p/${profile.id}/you/invoicing`, search: { step } } as never);

  const run = async (number: string, trigger: AllocationTrigger, expected?: AllocationExpected) => {
    reset();
    try {
      const result = await check.mutateAsync({ allocationNumber: number, entry: 'more', ...(expected ? { expected } : {}) });
      setAnswer(result);
      trackAllocationChecked(result, { entry: 'more', trigger });
    } catch (error) {
      const refusal = allocationRefusalOf(error);
      if (refusal === 'not_connected' || refusal === 'off') goTo('taxAuthority');
      else if (refusal === 'issuer_details') goTo('details');
      else if (refusal === 'invalid') setInvalid(true);
      else setUnreachable(true);
    }
  };

  const onCheck = () => {
    if (!text.trim()) return;
    setScan(null);
    void run(text.trim(), 'typed');
  };

  const onFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const problem = checkReceiptFile(file);
    if (problem) {
      showToast(t(`hosted.expenses.drawer.receipts.${problem}`));
      return;
    }
    reset();
    setScan(null);
    const { outcomes } = await uploads.upload([file]);
    const outcome = outcomes[0];
    if (outcome?.error || !outcome?.receipt) {
      const { key, seconds } = uploadErrorOf(outcome?.error);
      showToast(t(`hosted.receipts.errors.${key}`, { name: file.name, seconds: seconds ?? 0 }));
      return;
    }
    setReading(outcome.receipt.id);
  };

  const onRead = (receipt: ExpenseReceipt) => {
    setReading(null);
    const suggested: Partial<NonNullable<ExpenseReceipt['suggested']>> = receipt.suggested ?? {};
    const number = suggested.allocationNumber?.value;
    if (!number) {
      setNoNumber(true);
      inputRef.current?.focus();
      return;
    }
    const ils = suggested.currency?.value === 'ILS' || suggested.currency === undefined;
    const read: ScanRead = {
      receiptId: receipt.id,
      amountMinor: ils && suggested.totalMinor ? suggested.totalMinor.value : null,
      registrationNo: suggested.registrationNo?.value ?? null,
      vendorName: suggested.vendorName?.value ?? null,
    };
    setScan(read);
    setText(number);
    void run(number, 'scan', {
      ...(suggested.currency ? { currency: suggested.currency.value } : {}),
      ...(read.amountMinor ? { amountMinor: read.amountMinor } : {}),
      ...(suggested.date ? { occurredOn: suggested.date.value } : {}),
    });
  };

  const invoice = answer?.invoice ?? null;
  const differs = Boolean(answer?.mismatches.some((m) => m.field === 'amount') && scan?.amountMinor && invoice?.amountMinor && scan.amountMinor !== invoice.amountMinor);

  const addAsExpense = (pick: 'scan' | 'reported') => {
    if (!invoice) return;
    const filled = fillFromCheck(emptyExpenseValues(profile.timezone), invoice).values;
    const minor = pick === 'scan' && scan?.amountMinor ? scan.amountMinor : invoice.amountMinor;
    handOverExpensePrefill({
      values: { ...filled, ...(minor ? { amount: minorStringToDecimal(minor, 'ILS'), currency: 'ILS' as const } : {}), vendor: filled.vendor || scan?.vendorName || '', allocationNumber: invoice.allocationNumber },
      registrationNo: invoice.supplierTaxId ?? scan?.registrationNo ?? null,
      allocationNumber: invoice.allocationNumber,
      receiptId: scan?.receiptId ?? null,
      entry: 'more',
      readDiffered: differs,
    });
    onAddAsExpense();
  };

  const money = (minor: string | null) => (minor ? formatDecimal(minorStringToDecimal(minor, 'ILS'), 'ILS', language) : '');
  const busy = check.isPending || uploads.uploading || reading !== null;
  const fieldsOf = answer && answer.mismatches.length > 0 ? fieldsText(t, answer.mismatches.map((m) => m.field), language) : '';

  return (
    <Drawer title={t('hosted.allocationCheck.title')} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-allocation-check" data-testid="allocation-check">
        <form
          className="hp-allocation-check-form"
          onSubmit={(event) => {
            event.preventDefault();
            onCheck();
          }}
        >
          <div className="form-group">
            <label className="form-label" htmlFor="allocation-check-number">
              {t('hosted.expenses.allocation.label')}
            </label>
            <input
              id="allocation-check-number"
              ref={inputRef}
              className="form-input"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('hosted.expenses.allocation.placeholder')}
              value={text}
              aria-invalid={invalid || undefined}
              aria-describedby="allocation-check-note"
              onChange={(event) => {
                setText(event.target.value);
                reset();
              }}
            />
            {invalid && (
              <p className="form-error" id="allocation-check-note">
                {t('hosted.expenses.allocation.invalid')}
              </p>
            )}
            {noNumber && !invalid && (
              <p className="form-hint" id="allocation-check-note" data-testid="allocation-check-no-number">
                {t('hosted.allocationCheck.noNumber')}
              </p>
            )}
          </div>
          <div className="hp-allocation-check-actions">
            <Button type="submit" disabled={busy || !text.trim()}>
              {t('hosted.allocationCheck.check')}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
              {t('hosted.allocationCheck.upload')}
            </Button>
            <input ref={fileRef} type="file" hidden accept={RECEIPT_MIME_TYPES.join(',')} aria-label={t('hosted.allocationCheck.upload')} data-testid="allocation-check-file" onChange={(event) => void onFile(event.target.files)} />
          </div>
        </form>
        {(uploads.uploading || reading) && (
          <p className="hp-muted" role="status" data-testid="allocation-check-reading">
            {t('hosted.allocationCheck.reading')}
          </p>
        )}
        {reading && <ScanReader profileId={profile.id} receiptId={reading} onRead={onRead} />}
        {answer?.status === 'couldnt_check' && (
          <div className="hp-allocation-problem" role="status" data-testid="allocation-check-problem">
            <p>{t('hosted.allocationCheck.couldnt')}</p>
            {answer.reason === 'unknown' && <p className="hp-muted">{t('hosted.allocationCheck.unknown')}</p>}
            {answer.reason === 'reconnect' && (
              <button type="button" className="hp-link-button" onClick={() => goTo('taxAuthority')}>
                {t('hosted.allocationCheck.reconnect')}
              </button>
            )}
          </div>
        )}
        {unreachable && (
          <p className="hp-allocation-problem" role="status" data-testid="allocation-check-problem">
            {t('hosted.allocationCheck.couldnt')}
          </p>
        )}
        {invoice && <AnswerCard invoice={invoice} money={money} language={language} />}
        {answer?.status === 'mismatch' && (
          <div className="hp-allocation-problem" role="status" data-testid="allocation-check-mismatch">
            <p>{t('hosted.allocationCheck.mismatch', { field: fieldsOf })}</p>
            {differs && scan?.amountMinor && <p className="hp-muted">{t('hosted.allocationCheck.onScan', { amount: money(scan.amountMinor) })}</p>}
          </div>
        )}
        {invoice && !asking && (
          <Button type="button" onClick={() => (differs ? setAsking(true) : addAsExpense('reported'))} data-testid="allocation-check-add">
            {t('hosted.allocationCheck.add')}
          </Button>
        )}
        {invoice && asking && (
          <div className="hp-allocation-which" role="group" aria-label={t('hosted.allocationCheck.whichAmount')} data-testid="allocation-check-which">
            <p className="form-label">{t('hosted.allocationCheck.whichAmount')}</p>
            <Button type="button" onClick={() => addAsExpense('scan')} autoFocus>
              {t('hosted.allocationCheck.fromScan', { amount: money(scan?.amountMinor ?? null) })}
            </Button>
            <Button type="button" variant="secondary" onClick={() => addAsExpense('reported')}>
              {t('hosted.allocationCheck.fromTA', { amount: money(invoice.amountMinor) })}
            </Button>
          </div>
        )}
      </div>
    </Drawer>
  );
}

/** Reads the uploaded invoice until the server is done with it, then hands the receipt over once. */
function ScanReader({ profileId, receiptId, onRead }: { profileId: string; receiptId: string; onRead: (receipt: ExpenseReceipt) => void }) {
  const receipt = useReceipt(profileId, receiptId);
  const done = useRef(false);
  const data = receipt.data;
  // Still reading while the server says so; a read that timed out or failed leaves the field as it was.
  const waiting = receipt.readingShown;
  useEffect(() => {
    if (done.current || !data || waiting) return;
    done.current = true;
    onRead(data);
  }, [data, waiting, onRead]);
  useEffect(() => {
    // A failed read (404 or retries used up) leaves nothing to wait for: the field stays as it was.
    if (done.current || !receipt.isError || data) return;
    done.current = true;
    onRead({ suggested: {} } as ExpenseReceipt);
  }, [receipt.isError, data, onRead]);
  return null;
}

function AnswerCard({ invoice, money, language }: { invoice: AllocationInvoice; money: (minor: string | null) => string; language: 'en' | 'ar' | 'he' }) {
  const { t } = useLanguage();
  const amountLine = [money(invoice.amountMinor), invoice.vatMinor ? money(invoice.vatMinor) : ''].filter(Boolean).join(' · ');
  const rows: [string, string | null][] = [
    ['supplier', invoice.supplierName],
    ['dealer', invoice.supplierTaxId],
    ['date', invoice.invoiceDate ? formatDay(invoice.invoiceDate, language) : null],
    ['amount', amountLine || null],
  ];
  const labels: Record<string, string> = {
    supplier: t('hosted.allocationCheck.supplier'),
    dealer: t('hosted.allocationCheck.dealer'),
    date: t('hosted.allocationCheck.date'),
    amount: `${t('hosted.allocationCheck.amount')} · ${t('hosted.allocationCheck.vat')}`,
  };
  return (
    <dl className="hp-allocation-card" data-testid="allocation-check-card">
      {rows.map(([key, value]) =>
        value ? (
          <div key={key} className="hp-allocation-card-row">
            <dt>{labels[key]}</dt>
            <dd>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
