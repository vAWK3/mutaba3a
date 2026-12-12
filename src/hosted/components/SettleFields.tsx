import { Button } from '../../components/ui/Button';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import type { PaymentMethod } from '../api/client';
import { useIncomeMethods } from '../data/incomeMethods';
import { DateInput } from '../../components/ui/DateInput';

/**
 * The fields every Record payment drawer shares (MUT-1025): Paid on (today, backdated, never future), Method and
 * MUT-661's one document control, plus the Cancel / Save footer. RecordPaymentDrawer (one entry) and
 * SettleClientDrawer (several) both render these, so the two can't drift.
 */

export interface SettleDocumentControl {
  label: string;
  checked: boolean;
  /** A tax invoice's own Owed: the receipt is the payment, shown on and locked (ADR-280). */
  locked?: boolean;
  onChange: (checked: boolean) => void;
}

export interface SettleFieldsProps {
  /** Prefix for the inputs' ids, unique per drawer. */
  idPrefix: string;
  today: string;
  paidAt: string;
  onPaidAtChange: (value: string) => void;
  dateMessage: string | null;
  method: PaymentMethod;
  onMethodChange: (value: PaymentMethod) => void;
  /** MUT-412: applying received money, which already has its date and method: only the document control shows. */
  hideDateMethod?: boolean;
  /** Absent where no document is offered. */
  document?: SettleDocumentControl | null;
}

export function SettleFields({ idPrefix, today, paidAt, onPaidAtChange, dateMessage, method, onMethodChange, document, hideDateMethod = false }: SettleFieldsProps) {
  const { t } = useLanguage();
  const methods = useIncomeMethods();
  return (
    <>
      {!hideDateMethod && (
        <>
        <div className="form-group">
          <label className="form-label" htmlFor={`${idPrefix}-date`}>
            {t('hosted.settle.paidOn')}
          </label>
          <DateInput id={`${idPrefix}-date`} className="input" max={today} value={paidAt} onChange={(event) => onPaidAtChange(event.target.value)} />
          {dateMessage && <p className="form-error">{dateMessage}</p>}
        </div>

        <div className="form-group">
          <span className="form-label" id={`${idPrefix}-method-label`}>
            {t('hosted.settle.method')}
          </span>
          <SegmentedControl
            labelledBy={`${idPrefix}-method-label`}
            value={method}
            onChange={onMethodChange}
            options={methods.map((value) => ({ value, label: t(`hosted.payments.method.${value}`) }))}
          />
        </div>
        </>
      )}
      {document && (
        <label className="hp-settle-issue">
          <input type="checkbox" checked={document.checked} disabled={document.locked} onChange={(e) => document.onChange(e.target.checked)} data-testid="settle-issue" />
          <span>{document.label}</span>
        </label>
      )}
    </>
  );
}

export interface SettleFooterProps {
  formId: string;
  onCancel: () => void;
  disabled: boolean;
  saving: boolean;
  label: string;
  /** MUT-1662: a text action beside Cancel (Won't be paid). */
  secondary?: { label: string; onClick: () => void; testId: string };
}

export function SettleFooter({ formId, onCancel, disabled, saving, label, secondary }: SettleFooterProps) {
  const { t } = useLanguage();
  return (
    <div className="drawer-footer-right">
      {secondary && (
        <button type="button" className="hp-link-button press" onClick={secondary.onClick} data-testid={secondary.testId}>
          {secondary.label}
        </button>
      )}
      <Button type="button" variant="secondary" onClick={onCancel}>
        {t('common.cancel')}
      </Button>
      <Button type="submit" form={formId} disabled={disabled} aria-disabled={saving || undefined}>
        {saving ? t('common.saving') : label}
      </Button>
    </div>
  );
}
