import { useLanguage } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { trackPortal } from '../analytics/portalAnalytics';
import { DateFilter, FilterBar, SelectFilter } from './FilterControls';
import type { SupplierDateFilters as Filters } from '../data/filters';
import { hasSupplierDate } from '../data/supplierDateFilter';
import { offeredPresets, presetOf, rangeOfPreset, type DatePreset, type DatePresetContext } from '../data/datePresets';

/**
 * MUT-1423: the Supplier and Date (from–to) filters under Bills and Needs receipt. The suppliers offered are the ones
 * the list names. Every choice is a URL key (`supplier`, `from`, `to`), kept by the page's own `setSearch`; using one is
 * counted as `expense_view_opened` with its `filter` (contract 2.52.0).
 */
export function SupplierDateBar({ view, filters, suppliers, presets, onChange }: { view: 'bills' | 'needs'; filters: Filters; suppliers: string[]; /** MUT-1486: the Date presets' day and VAT period; absent = no presets. */ presets?: DatePresetContext; onChange: (next: Filters) => void }) {
  const { t } = useLanguage();
  const change = (next: Filters, used: 'supplier' | 'date' | 'vat_period') => {
    void trackPortal('expense_view_opened', { view, filter: used });
    onChange(next);
  };
  const named = filters.supplier && !suppliers.includes(filters.supplier) ? [filters.supplier, ...suppliers] : suppliers;
  return (
    <FilterBar>
      <SelectFilter<string>
        label={t('hosted.listFilters.supplier')}
        value={filters.supplier}
        onChange={(supplier) => change({ ...filters, supplier }, 'supplier')}
        options={named.map((value) => ({ value, label: value }))}
      />
      {presets && (
        <SelectFilter<DatePreset>
          label={t('hosted.listFilters.period')}
          value={presetOf(filters, presets)}
          onChange={(preset) => {
            const range = preset ? rangeOfPreset(preset, presets) : null;
            const { from: _from, to: _to, ...rest } = filters; // eslint-disable-line @typescript-eslint/no-unused-vars
            change(range ? { ...rest, ...range } : rest, preset === 'vatPeriod' ? 'vat_period' : 'date');
          }}
          options={offeredPresets(presets).map((value) => ({ value, label: t(`hosted.listFilters.presets.${value}`) }))}
        />
      )}
      <DateFilter label={t('hosted.listFilters.from')} value={filters.from} onChange={(from) => change({ ...filters, from }, 'date')} />
      <DateFilter label={t('hosted.listFilters.to')} value={filters.to} onChange={(to) => change({ ...filters, to }, 'date')} />
      {hasSupplierDate(filters) && (
        <Button variant="secondary" size="sm" onClick={() => onChange({})}>
          {t('hosted.listFilters.clear')}
        </Button>
      )}
    </FilterBar>
  );
}
