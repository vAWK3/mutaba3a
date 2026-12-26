import { useId, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { LAST_DAY, payDayLabelKey, type MoneyKind } from '../../data/moneyIn';

const DAYS = Array.from({ length: 30 }, (_, at) => at + 1);

/** The day of the month it is expected; the last entry is the month's last day. */
export function PayDayField({ kind, value, onChange }: { kind: MoneyKind | null; value: number; onChange: (day: number) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>
        {t(payDayLabelKey(kind))}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(DAYS.find((day) => String(day) === e.target.value) ?? LAST_DAY)}>
        {DAYS.map((day) => (
          <option key={day} value={day}>
            {day}
          </option>
        ))}
        <option value={LAST_DAY}>{t('hosted.moneyIn.lastDay')}</option>
      </select>
    </div>
  );
}

const SLIP_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const SLIP_MAX_BYTES = 10 * 1024 * 1024;

/** A salary's payslip: a PDF, JPEG or PNG up to 10 MB. */
export function PayslipField({ onPick, disabled }: { onPick: (file: File | null) => void; disabled?: boolean | undefined }) {
  const { t } = useLanguage();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>
        {t('hosted.moneyIn.payslip')}
      </label>
      <input
        id={id}
        className="input"
        type="file"
        accept={SLIP_TYPES.join(',')}
        disabled={disabled}
        aria-invalid={error !== null || undefined}
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          const wrong = !file ? null : !SLIP_TYPES.includes(file.type) ? 'hosted.external.wrongType' : file.size > SLIP_MAX_BYTES ? 'hosted.external.tooLarge' : null;
          setError(wrong);
          onPick(wrong ? null : file);
        }}
      />
      {error && (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
