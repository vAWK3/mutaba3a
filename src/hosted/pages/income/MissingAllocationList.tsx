import { Button } from '../../../components/ui/Button';
import { CheckIcon } from '../../../components/icons/generated/CheckIcon';
import { useLanguage } from '../../../lib/i18n/core';
import { QueryView, Skeleton } from '../../components/QueryView';
import type { MissingAllocationItem, useMissingAllocations } from '../../data/afterIssue';
import type { useReceiptSelection } from '../../data/receiptSelection';
import { formatDay } from '../../format/dates';
import { DecimalAmount } from '../../format/DecimalAmount';

/**
 * MUT-2799: Income's "No allocation number" filter: the documents still without one, with what the Tax Authority asks
 * about first (amount before VAT), Add number on each, and the same picking as the list.
 */
export function MissingAllocationList({ query, items, selection, offline, onOpen, onAdd }: {
  query: ReturnType<typeof useMissingAllocations>;
  items: MissingAllocationItem[];
  selection: ReturnType<typeof useReceiptSelection>;
  offline: boolean;
  onOpen: (id: string) => void;
  /** Absent: the person may not issue, so may not add one. */
  onAdd?: ((id: string) => void) | undefined;
}) {
  const { t, language } = useLanguage();
  const ids = items.map((item) => item.id);
  const all = ids.length > 0 && ids.every((id) => selection.isSelected(id));
  return (
    <QueryView
      queries={[query]}
      data={query.data ? items : undefined}
      loading={<Skeleton rows={4} />}
      isEmpty={(r) => r.length === 0}
      empty={
        query.data?.total === 0 ? (
          <div className="hp-empty" role="status" data-testid="allocation-complete">
            <CheckIcon size={32} />
            <p>{t('hosted.copies.complete')}</p>
          </div>
        ) : null
      }
    >
      {(rows) => (
        <section aria-label={t('hosted.expenses.allocation.badge')} data-testid="allocation-missing-list">
          <div className="hp-alloc-row hp-alloc-row--head">
            <input type="checkbox" aria-label={t('hosted.issue.list.sel.all')} checked={all} disabled={offline} onChange={() => (all ? selection.clear() : selection.selectLoaded(ids))} />
            <span>{t('hosted.issue.colDocument')}</span>
            <span>{t('hosted.issue.colDate')}</span>
            <span>{t('hosted.issue.allocation.net')}</span>
            <span>{t('hosted.issue.gross')}</span>
            <span />
          </div>
          <ul className="hp-alloc-list-table">
            {rows.map((item) => {
              const name = `${t(`hosted.issue.types.${item.docType}`)} ${item.number}`;
              return (
                <li key={item.id} className="hp-alloc-row" data-testid="allocation-row">
                  <input type="checkbox" aria-label={t('hosted.issue.list.sel.row', { name })} checked={selection.isSelected(item.id)} disabled={offline} onChange={() => undefined} onClick={(e) => (e.shiftKey ? selection.range(item.id, ids) : selection.toggle(item.id))} />
                  <button type="button" className="hp-link-button hp-alloc-doc press" onClick={() => onOpen(item.id)}>
                    <strong>{name}</strong>
                    <span className="hp-muted">
                      <bdi>{item.customerName}</bdi>
                    </span>
                  </button>
                  <span className="hp-alloc-wide">{formatDay(item.documentDate, language)}</span>
                  <span className="hp-alloc-wide hp-alloc-amount">
                    <DecimalAmount value={item.net} currency={item.currency} />
                  </span>
                  <span className="hp-alloc-wide hp-alloc-amount">
                    <DecimalAmount value={item.gross} currency={item.currency} />
                  </span>
                  {onAdd ? (
                    <Button variant="secondary" size="sm" onClick={() => onAdd(item.id)} data-testid="allocation-add">
                      {t('hosted.copies.addNumber')}
                    </Button>
                  ) : (
                    <span />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </QueryView>
  );
}
