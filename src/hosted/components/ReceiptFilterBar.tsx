import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { useMediaQuery } from '../../lib/motion/mediaQuery';
import type { ReceiptSort, ReceiptsPageSearch } from '../data/filters';
import { addedChoice, hasAnyFilter, invoiceChoice, WIDE_QUERY, withAdded, withInvoice } from '../data/receiptFilters';
import type { VatRhythm } from '../lib/receiptDatePresets';
import { MoreActionsMenu } from './MoreActionsMenu';
import { ReceiptDateChip } from './ReceiptDateChip';

/**
 * MUT-1334: the chips over the receipts (layout A): Invoice date and Added, and on a narrow window a Sort entry (the wide
 * list sorts from its Invoice date header). Under them the count line: "N receipts", Clear filters while a filter is on,
 * and `trailing` (MUT-1333's "Download these N"). Every choice is a URL key.
 */
export interface ReceiptFilterBarProps {
  search: ReceiptsPageSearch;
  setSearch: (next: ReceiptsPageSearch) => void;
  today: string;
  vat: VatRhythm;
}

export function ReceiptFilterBar({ search, setSearch, today, vat }: ReceiptFilterBarProps) {
  const { t } = useLanguage();
  const wide = useMediaQuery(WIDE_QUERY);
  const sortOptions: { value: ReceiptSort; key: string }[] = [
    { value: 'invoice_desc', key: 'hosted.receipts.library.sort.invoiceDesc' },
    { value: 'invoice_asc', key: 'hosted.receipts.library.sort.invoiceAsc' },
  ];
  return (
    <div className="hp-receipt-filters" role="group" aria-label={t('hosted.receipts.library.filtersLabel')}>
      <ReceiptDateChip kind="inv" label={t('hosted.receipts.library.filter.invoiceDate')} value={invoiceChoice(search)} today={today} vat={vat} onChange={(next) => setSearch(withInvoice(search, next))} />
      <ReceiptDateChip kind="added" label={t('hosted.receipts.library.filter.added')} value={addedChoice(search)} today={today} vat={vat} onChange={(next) => setSearch(withAdded(search, next))} />
      {!wide && (
        <span className={`hp-datechip ${search.sort ? 'hp-datechip-on' : ''}`}>
          <MoreActionsMenu
            label={t('hosted.receipts.library.sort.label')}
            actions={sortOptions.map((o) => ({
              label: `${search.sort === o.value ? '✓ ' : ''}${t(o.key)}`,
              onSelect: () =>
                setSearch({
                  ...search,
                  sort: search.sort === o.value ? undefined : o.value,
                }),
            }))}
            buttonClassName="hp-datechip-button"
            panelClassName="hp-sortmenu"
          >
            {t('hosted.receipts.library.sort.label')}
          </MoreActionsMenu>
        </span>
      )}
    </div>
  );
}

export interface ReceiptCountLineProps {
  /** The matching count (the server's `matchingCount`), or null while unknown. */
  count: number | null;
  search: ReceiptsPageSearch;
  onClear: () => void;
  trailing?: ReactNode;
}

export function ReceiptCountLine({ count, search, onClear, trailing }: ReceiptCountLineProps) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <div className="hp-receipt-countline">
      <span role="status" aria-live="polite">
        {count === null ? '' : tp('hosted.receipts.library.count', count)}
      </span>
      {hasAnyFilter(search) && (
        <button type="button" className="hp-link-button press" onClick={onClear}>
          {t('hosted.receipts.library.clearFilters')}
        </button>
      )}
      {trailing}
    </div>
  );
}
