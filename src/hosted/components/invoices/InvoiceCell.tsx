import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DateInput } from '../../../components/ui/DateInput';
import { useLanguage } from '../../../lib/i18n/core';
import type { IncomeInvoice, UpdateIncomeInvoiceRequest } from '../../api/client';
import { isStale, usePatchIncomeInvoice } from '../../data/incomeInvoiceQueries';
import { netFromEdits } from '../../data/invoiceInbox';
import { decimalToMinorString, minorStringToDecimal } from '../../format/minor';
import { useToast } from '../Toast';

/**
 * MUT-509 (§5.3): a sheet cell the person can correct. A text button until Enter or a click mounts the input (a
 * 500-row sheet stays light); Enter or leaving the cell saves with If-Match, Escape keeps what was there. A total or
 * VAT change sends the amount before VAT with it. A stale version or a failure says so in a toast.
 */
export type CellField = 'number' | 'documentDate' | 'grossMinor' | 'vatMinor';

export function InvoiceCell({ profileId, item, field, label, children, compact = false }: { profileId: string; item: IncomeInvoice; field: CellField; label: string; children?: ReactNode; compact?: boolean }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const patch = usePatchIncomeInvoice(profileId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const settled = useRef(false);
  const currency = item.fields.currency ?? 'ILS';
  const amount = field === 'grossMinor' || field === 'vatMinor';
  const initial = () => {
    const value = item.fields[field];
    if (value === null) return '';
    return amount ? minorStringToDecimal(value, currency) : value;
  };

  const bodyOf = (value: string): UpdateIncomeInvoiceRequest | null => {
    if (!amount) return { [field]: value === '' ? null : value };
    const minor = value === '' ? null : decimalToMinorString(value, currency);
    if (value !== '' && minor === null) return null;
    const gross = field === 'grossMinor' ? minor : item.fields.grossMinor;
    const vat = field === 'vatMinor' ? minor : item.fields.vatMinor;
    const net = netFromEdits(gross, vat);
    return { [field]: minor, ...(net === null ? {} : { netMinor: net }) };
  };

  const finish = async (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    setEditing(false);
    const value = draft.trim();
    if (!save || value === initial()) return;
    const body = bodyOf(value);
    if (!body) return showToast(t('hosted.invoices.refusal.AMOUNT_INVALID'));
    try {
      await patch.mutateAsync({ item, patch: body });
    } catch (error) {
      showToast(t(isStale(error) ? 'hosted.invoices.toast.stale' : 'hosted.invoices.toast.cellFailed'));
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void finish(true);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      void finish(false);
    }
  };

  if (editing) {
    const props = { 'aria-label': label, autoFocus: true, value: draft, onBlur: () => void finish(true), onKeyDown, onChange: (event: { target: { value: string } }) => setDraft(event.target.value) };
    if (field === 'documentDate') return <DateInput className="input hp-invoice-cell-input" {...props} />;
    if (field === 'number') return <input className="input hp-invoice-cell-input" dir="ltr" {...props} />;
    return <input className="input hp-invoice-cell-input" inputMode="decimal" {...props} />;
  }
  return (
    <button
      type="button"
      className={compact ? 'hp-invoice-cell hp-invoice-cell-compact press' : 'hp-invoice-cell press'}
      aria-label={label}
      onClick={() => {
        settled.current = false;
        setDraft(initial());
        setEditing(true);
      }}
    >
      {compact ? <span aria-hidden="true">✎</span> : children}
    </button>
  );
}
