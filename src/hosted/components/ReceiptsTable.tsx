import { useMemo, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import type { ReceiptListItem } from '../api/client';
import type { ReceiptSort } from '../data/filters';
import { nextSort, receiptStatusKey, vendorOf } from '../data/receiptFilters';
import { DecimalAmount } from '../format/DecimalAmount';
import { formatDay, formatInstantTime } from '../format/dates';
import { libraryFlagOf } from '../lib/booksCheckView';
import { EmailSourceMark } from './EmailSourceMark';
import { HostedTable, type Column } from './HostedTable';
import { MoreActionsMenu, type MoreAction } from './MoreActionsMenu';
import { ImageThumb } from './ReceiptCard';

/**
 * MUT-1334: the Receipts page as a list on a wide window (>= 1024 px; below it the grid of cards): thumbnail, invoice
 * date (the one sortable header, `aria-sort`), when it was added with its 24-hour time, vendor or file name, amount in its
 * own currency (ADR-004), status with the books check's word and the email mark. A row opens the receipt.
 */
export interface ReceiptsTableProps {
  profileId: string;
  items: readonly ReceiptListItem[];
  sort: ReceiptSort | undefined;
  onSort: (next: ReceiptSort) => void;
  onOpen: (item: ReceiptListItem) => void;
  /** The receipt's page, for its link. */
  pathOf: (item: ReceiptListItem) => string;
  /** MUT-503/589: the row's ⋯ menu (Move), as on a card; absent or empty, none. */
  actionsFor?: (item: ReceiptListItem) => readonly MoreAction[] | undefined;
  leavingId?: string | null;
  /** MUT-1333: the page's selection; absent, the list has no checkbox column. */
  select?: TableSelection;
}

/** MUT-1333: `onPick` gets the modifier (Shift extends a range); `selecting` makes a row click pick instead of open. */
export interface TableSelection {
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onPick: (id: string, shift: boolean) => void;
  /** The header checkbox: every loaded row, some of them, or none. */
  loaded: 'all' | 'some' | 'none';
  onPickLoaded: () => void;
}

export function ReceiptsTable({ profileId, items, sort, onSort, onOpen, pathOf, actionsFor, leavingId, select }: ReceiptsTableProps) {
  const { t, language } = useLanguage();
  const columns = useMemo<Column<ReceiptListItem>[]>(
    () => [
      ...(select
        ? [
            {
              key: 'select', phone: 'lead' as const,
              header: (
                <button type="button" role="checkbox" aria-checked={select.loaded === 'all' ? true : select.loaded === 'some' ? 'mixed' : false} aria-label={t('hosted.receipts.library.selectLoaded')} className="hp-receipt-select-row press" onClick={select.onPickLoaded}>
                  <span className="hp-receipt-select-box" aria-hidden="true">
                    {select.loaded === 'all' ? '✓' : select.loaded === 'some' ? '–' : ''}
                  </span>
                </button>
              ),
              className: 'hp-receipts-col-select',
              cell: (item: ReceiptListItem) => (
                <button type="button" role="checkbox" aria-checked={select.isSelected(item.id)} aria-label={t('hosted.receipts.library.selectOne', { name: item.filename })} className="hp-receipt-select-row press" onClick={(event) => { event.stopPropagation(); select.onPick(item.id, event.shiftKey); }}>
                  <span className="hp-receipt-select-box" aria-hidden="true">
                    {select.isSelected(item.id) ? '✓' : ''}
                  </span>
                </button>
              ),
            },
          ]
        : []),
      {
        key: 'thumb', phone: 'lead',
        header: <span className="sr-only">{t('hosted.receipts.library.col.thumb')}</span>,
        className: 'hp-receipts-col-thumb',
        cell: (item) =>
          item.mimeType === 'application/pdf' && item.hasThumbnail !== true ? (
            <span className="hp-receipt-thumb hp-receipt-thumb-pdf hp-receipts-row-thumb" aria-hidden="true">
              {t('hosted.receipts.pdf')}
            </span>
          ) : (
            <span className="hp-receipts-row-thumb">
              <ImageThumb profileId={profileId} item={item} />
            </span>
          ),
      },
      {
        key: 'invoice',
        header: (
          <button type="button" className="hp-sort-header press" onClick={() => onSort(nextSort(sort))}>
            {t('hosted.receipts.library.col.invoice')}
            <span aria-hidden="true" className="hp-sort-mark">
              {sort === 'invoice_asc' ? '↑' : sort === 'invoice_desc' ? '↓' : ''}
            </span>
          </button>
        ),
        ariaSort: sort === 'invoice_asc' ? 'ascending' : sort === 'invoice_desc' ? 'descending' : 'none',
        cell: (item) => (item.invoiceOn ? <bdi>{formatDay(item.invoiceOn, language)}</bdi> : '—'),
      },
      {
        key: 'added', phone: 'detail',
        header: t('hosted.receipts.library.col.added'),
        cell: (item) => <bdi>{formatInstantTime(item.createdAt, language)}</bdi>,
      },
      {
        key: 'vendor', phone: 'title',
        header: t('hosted.receipts.library.col.vendor'),
        cell: (item) => {
          const flag = item.filingStatus === 'FILED' ? null : libraryFlagOf(item.id, item.checks);
          return (
            <Link
              to={pathOf(item)}
              className="hp-receipt-row-link"
              onClick={(event) => {
                event.stopPropagation();
                // MUT-1333: in selection mode, or with Cmd/Ctrl, a click picks the receipt instead of opening it.
                if (select && (select.selecting || event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  select.onPick(item.id, event.shiftKey);
                }
              }}
              aria-label={[t('hosted.receipts.open', { name: item.filename }), flag ? t(`hosted.booksCheck.lib.${flag.key}`) : ''].filter(Boolean).join(', ')}
            >
              <bdi dir="auto">{vendorOf(item)}</bdi>
            </Link>
          );
        },
      },
      {
        key: 'amount', phone: 'amount',
        header: t('hosted.receipts.library.col.amount'),
        numeric: true,
        cell: (item) => (item.expense ? <DecimalAmount value={item.expense.amount} currency={item.expense.currency} /> : '—'),
      },
      {
        key: 'status', phone: (item) => (item.filingStatus !== 'FILED' || item.reading === 'pending' ? 'detail' : 'hide'),
        header: t('hosted.receipts.library.col.status'),
        cell: (item) => {
          const status = item.filingStatus === 'FILED' ? 'filed' : 'to_review';
          const flag = status === 'to_review' ? libraryFlagOf(item.id, item.checks) : null;
          return (
            <span className="hp-receipts-status">
              <span className={`hp-receipt-chip hp-receipt-chip-${status}`}>{t(receiptStatusKey(item))}</span>
              {flag && (
                <span className={`hp-bc-chip hp-bc-chip-${flag.tone}`} data-books-check-flag={flag.key}>
                  {t(`hosted.booksCheck.lib.${flag.key}`)}
                </span>
              )}
              {item.source === 'email' && <EmailSourceMark label={t('hosted.emailIn.fromEmail')} />}
              {item.reading === 'pending' && <span className="hp-receipt-card-day">{t('hosted.receipts.reading')}</span>}
            </span>
          );
        },
      },
      ...(actionsFor
        ? [
            {
              key: 'actions',
              header: <span className="sr-only">{t('hosted.receipts.library.col.actions')}</span>,
              stickyEnd: true,
              cell: (item: ReceiptListItem) => {
                const actions = actionsFor(item);
                return actions && actions.length > 0 ? (
                  <span className="hp-row-menu-anchor">
                    <MoreActionsMenu
                      label={t('hosted.receipts.moreActions', {
                        name: item.filename,
                      })}
                      actions={actions}
                      buttonClassName="hp-receipt-row-more"
                      panelClassName="hp-receipt-row-menu"
                    >
                      <span aria-hidden="true">⋯</span>
                    </MoreActionsMenu>
                  </span>
                ) : null;
              },
            },
          ]
        : []),
    ],
    [profileId, sort, onSort, pathOf, actionsFor, select, t, language],
  );
  const shift = useRef(false);
  return (
    <div
      onClickCapture={(event) => {
        shift.current = event.shiftKey;
      }}
    >
      <HostedTable
        columns={columns}
        rows={[...items]}
        rowKey={(item) => item.id}
        label={t('hosted.receipts.listLabel')}
        onRowClick={(item) => (select?.selecting ? select.onPick(item.id, shift.current) : onOpen(item))}
        linkColumn="none"
        rowAttrs={(item) => ({
          'data-receipt-id': item.id,
          'data-status': item.filingStatus === 'FILED' ? 'filed' : 'to_review',
        })}
        rowClassName={(item) => [item.id === leavingId ? 'hp-receipt-row-leaving' : '', select?.isSelected(item.id) ? 'hp-receipt-row-selected' : ''].filter(Boolean).join(' ') || undefined}
      />
    </div>
  );
}
