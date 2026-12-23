/* eslint-disable react-refresh/only-export-components */
import { QuestionMark } from '../inquiries/QuestionMark';
import type { OpenInquiry } from '../inquiries/inquiryRules';
import { useMemo } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { Currency, ShareLinkEntry } from '../api/client';
import { DecimalAmount } from '../format/DecimalAmount';
import { moneyDay, type DeskEntry } from '../pages/client-books/clientBooksRules';
import { HostedTable, type Column } from './HostedTable';
import { OfficeWroteMark } from './OfficeWroteMark';
import { writerOf, type OfficeWriterOf } from '../pages/client-books/clientBookWriteRules';

/**
 * MUT-562 (D10): one table for a client's entries on the Client books desk and on a share link's page. The two read
 * different routes (the profile feed with ids; the link feed with names), so each is shaped into the same row first.
 * Amounts are signed (an expense goes out, a received payment comes in) and keep their currency (ADR-004). Read-only:
 * a row opens its receipts, nothing else.
 */

export interface EntryRow {
  key: string;
  kind: 'expense' | 'income';
  /** The money date, `YYYY-MM-DD`. */
  date: string;
  what: string | null;
  category: string | null;
  /** Ready receipts; null for income (none can be attached). */
  receiptCount: number | null;
  /** Signed decimal string. */
  amount: string;
  currency: Currency;
  /** The expense id (desk) or the entry key (link page) the receipt pane opens with. */
  receiptRef: string | null;
  /** MUT-1777: a received row's payment id, which the office's income drawer opens with; null on every other row. */
  incomeId?: string | null;
  /** MUT-1728: the accountant's office wrote or amended this row (its mark); absent on a share link's rows. */
  writer?: OfficeWriterOf | null;
  /** MUT-1564: the open question about it; its icon shows once the client answered. Absent on a share link's rows. */
  question?: OpenInquiry | undefined;
}

const negate = (amount: string) => (amount.startsWith('-') ? amount.slice(1) : `-${amount}`);

/** A desk feed row; categories by id (archived ones too). */
export function deskRow(entry: DeskEntry, categories: ReadonlyMap<string, string> | undefined): EntryRow {
  if (entry.kind === 'expense') {
    const { expense } = entry;
    return {
      key: `e:${expense.id}`,
      kind: 'expense',
      date: expense.occurredOn,
      what: expense.title ?? expense.vendor ?? null,
      category: expense.categoryId ? (categories?.get(expense.categoryId) ?? null) : null,
      receiptCount: expense.receiptCount,
      amount: negate(expense.amount),
      currency: expense.currency,
      receiptRef: expense.id,
      writer: writerOf(entry, null),
      question: entry.openInquiry,
    };
  }
  const { income } = entry;
  return { key: `r:${income.id}`, kind: 'income', date: income.occurredOn, what: income.title ?? null, category: null, receiptCount: null, amount: income.amount, currency: income.currency, receiptRef: null, incomeId: entry.kind === 'received' ? income.id : null, writer: writerOf(entry, null), question: entry.openInquiry };
}

/** A share link's row: names already, an opaque key instead of an id. */
export function linkRow(entry: ShareLinkEntry): EntryRow {
  if (entry.kind === 'expense') {
    const { expense } = entry;
    return {
      key: `e:${expense.key}`,
      kind: 'expense',
      date: expense.occurredOn,
      what: expense.title ?? expense.vendor ?? null,
      category: expense.category,
      receiptCount: expense.receiptCount,
      amount: negate(expense.amount),
      currency: expense.currency,
      receiptRef: expense.key,
    };
  }
  const { income } = entry;
  return { key: `r:${income.key}`, kind: 'income', date: income.occurredOn, what: income.title ?? income.client ?? null, category: null, receiptCount: null, amount: income.amount, currency: income.currency, receiptRef: null };
}

interface EntriesTableProps {
  rows: EntryRow[];
  label: string;
  /** Opens a row's receipts; rows without one don't open. */
  onOpenReceipt?: (row: EntryRow) => void;
  /** The open row, marked in the table while its pane shows. */
  openKey?: string | null;
  /** MUT-1728: which rows open (default: those with a receipt); the page decides what a row opens. */
  canOpenRow?: (row: EntryRow) => boolean;
  /** MUT-1728: the after-save `row-flash` for a row's key. */
  flashed?: (row: EntryRow) => boolean;
}

export function EntriesTable({ rows, label, onOpenReceipt, openKey = null, canOpenRow, flashed }: EntriesTableProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const columns = useMemo<Column<EntryRow>[]>(
    () => [
      { key: 'date', phone: 'detail', header: t('hosted.clientBooks.table.date'), cell: (row) => <span className="hp-nowrap">{moneyDay(row.date, language)}</span> },
      {
        key: 'what', phone: 'title',
        header: t('hosted.clientBooks.table.what'),
        cell: (row) => (
          <>
            <bdi dir="auto">{row.what ?? t(row.kind === 'expense' ? 'hosted.clientBooks.table.untitled' : 'hosted.clientBooks.table.receivedFrom')}</bdi>
            <QuestionMark inquiry={row.question} side="accountant" />
            {row.writer && (
              <>
                {' '}
                <OfficeWroteMark writer={row.writer} />
              </>
            )}
          </>
        ),
      },
      {
        key: 'category',
        header: t('hosted.clientBooks.table.category'),
        cell: (row) => (row.kind === 'income' ? t('hosted.clientBooks.table.income') : <bdi dir="auto">{row.category ?? '—'}</bdi>),
      },
      {
        key: 'receipt', phone: (row) => (row.kind === 'expense' && !row.receiptCount ? 'detail' : 'hide'),
        header: t('hosted.clientBooks.table.receipt'),
        cell: (row) => (row.receiptCount ? tp('hosted.clientBooks.table.receipts', row.receiptCount) : t('hosted.clientBooks.table.noReceipt')),
      },
      { key: 'amount', phone: 'amount', header: t('hosted.clientBooks.table.amount'), numeric: true, cell: (row) => <DecimalAmount value={row.amount} currency={row.currency} /> },
    ],
    [t, tp, language],
  );
  return (
    <HostedTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.key}
      label={label}
      linkColumn="what"
      onRowClick={onOpenReceipt}
      canOpen={canOpenRow ?? ((row) => (row.receiptCount ?? 0) > 0)}
      rowClassName={(row) => [row.key === openKey ? 'hp-row-open' : '', flashed?.(row) ? 'row-flash' : ''].filter(Boolean).join(' ') || undefined}
    />
  );
}
