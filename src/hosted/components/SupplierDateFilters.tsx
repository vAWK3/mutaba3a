import { useLanguage } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { trackPortal } from '../analytics/portalAnalytics';
import { DateFilter, FilterBar, SelectFilter } from './FilterControls';
import type { SupplierDateFilters as Filters } from '../data/filters';
import { hasSupplierDate } from '../data/supplierDateFilter';

/**
 * MUT-1423: the Supplier and Date (from–to) filters under Bills and Needs receipt. The suppliers offered are the ones
 * the list names. Every choice is a URL key (`supplier`, `from`, `to`), kept by the page's own `setSearch`; using one is
 * counted as `expense_view_opened` with its `filter` (contract 2.52.0).
 */
export function SupplierDateBar({ view, filters, suppliers, onChange }: { view: 'bills' | 'needs'; filters: Filters; suppliers: string[]; onChange: (next: Filters) => void }) {
  const { t } = useLanguage();
  const change = (next: Filters, used: 'supplier' | 'date') => {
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
