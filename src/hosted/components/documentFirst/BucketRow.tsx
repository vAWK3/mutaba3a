import { ChevronIcon, ReceiptIcon, TaxInvoiceIcon, UndoIcon } from '../../../components/icons/generated';
import type { Currency, WithoutBucketCurrency } from '../../api/client';
import { DecimalAmount } from '../../format/DecimalAmount';
import './documentFirst.css';

/**
 * MUT-1652 (MUT-1650 D7, option A "quiet row"): the bucket row, the last row of a document-first list. It reads like the
 * list's own rows with an empty dashed thumbnail: the bucket's name, its count, its totals stacked per currency (never
 * summed across currencies, ADR-004) and a mirrored ›. The caller hides it when the bucket is empty and opens the drawer
 * through a URL key (drawer-first).
 */
export interface BucketRowProps {
  kind: 'expense' | 'income' | 'written-off';
  label: string;
  countText: string;
  currencies: readonly WithoutBucketCurrency[];
  onOpen: () => void;
}

export function BucketRow({ kind, label, countText, currencies, onOpen }: BucketRowProps) {
  // MUT-1662 (wireframe option B): Written off takes the undo icon in a dashed circle.
  const Thumb = kind === 'expense' ? ReceiptIcon : kind === 'income' ? TaxInvoiceIcon : UndoIcon;
  return (
    <button type="button" className="hp-bucket-row press" onClick={onOpen} data-testid={`bucket-row-${kind}`}>
      <span className={`hp-bucket-thumb${kind === 'written-off' ? ' hp-bucket-thumb-round' : ''}`} aria-hidden="true">
        {Thumb && <Thumb size={20} />}
      </span>
      <span className="hp-bucket-main">
        <span className="hp-bucket-name">{label}</span>
        <span className="hp-bucket-meta">{countText}</span>
      </span>
      <span className="hp-bucket-totals">
        {currencies.map((c) => (
          <DecimalAmount key={c.currency} value={c.total} currency={c.currency as Currency} />
        ))}
      </span>
      <ChevronIcon size={16} className="hp-bucket-chevron" />
    </button>
  );
}
