import { useId } from 'react';
import { DateField } from '../../../components/ui/DateField';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { presetPeriod, type Month, type Period, type Preset } from './clientBooksRules';

/** The desk's period: this month, quarter or year, or the months a person names. Also the ledger's (MUT-1288). */
export function PeriodFilter({ period, current, onChange }: { period: Period; current: Month; onChange: (next: Period) => void }) {
  const { t } = useLanguage();
  const ids = useId();
  return (
    <fieldset className="hp-client-book-filter">
      <legend>{t('hosted.clientBooks.filters.period')}</legend>
      <SegmentedControl<Preset>
        ariaLabel={t('hosted.clientBooks.filters.period')}
        value={period.preset}
        onChange={(preset) => onChange(preset === 'custom' ? { ...period, preset } : presetPeriod(preset, current))}
        options={(['month', 'quarter', 'year', 'custom'] as const).map((value) => ({ value, label: t(`hosted.clientBooks.filters.${value}`) }))}
      />
      {period.preset === 'custom' && (
        <div className="hp-client-book-months">
          <label htmlFor={`${ids}-from`}>{t('hosted.clientBooks.filters.fromMonth')}</label>
          <DateField id={`${ids}-from`} mode="month" max={current} value={period.from} onValueChange={(next) => next && onChange({ ...period, from: next })} />
          <label htmlFor={`${ids}-to`}>{t('hosted.clientBooks.filters.toMonth')}</label>
          <DateField id={`${ids}-to`} mode="month" max={current} value={period.to} onValueChange={(next) => next && onChange({ ...period, to: next })} />
        </div>
      )}
    </fieldset>
  );
}
