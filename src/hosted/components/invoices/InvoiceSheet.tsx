import { useMemo, useState, type ReactNode } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { IncomeInvoice, IncomeInvoiceDailyGroup } from '../../api/client';
import { asOf, actionOptionsOf, filterCounts, INBOX_FILTERS, outcomeKeyOf, rowsInFilter, rowsOf, type FilterContext, type InboxAs, type InboxFilter, type InboxRow } from '../../data/invoiceInbox';
import type { InvoiceView } from '../../data/incomeInvoiceQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { HostedTable, type Column } from '../HostedTable';
import { Empty } from '../QueryView';
import { InvoicePreviewTrigger } from './InvoicePreviewPopover';

/**
 * MUT-509 (AC3, AC4, §5.3): the inbox as a sheet. To review: an item per row, a day of walk-in sales as one total row
 * (its receipts under it while open; a day mixing VAT rates as one row per rate; a Z report alone), filter chips with
 * counts, and each row's type, number, client, date, total, VAT, As and action. Registered and All: what became of each.
 * The Document cell opens the review drawer and previews the original on hover or focus.
 */
export interface InvoiceSheetProps {
  profileId: string;
  view: InvoiceView;
  items: IncomeInvoice[];
  dailyGroups: IncomeInvoiceDailyGroup[];
  filter: InboxFilter | 'all';
  onFilter: (filter: InboxFilter | 'all') => void;
  onOpen: (id: string) => void;
  receiptsLibrary: boolean;
  /** Under the table: Show more, when the list has another page. */
  footer?: ReactNode;
}

const NO_REFUSALS: FilterContext = { refused: new Map() };
const MISSING = '—';

const OUTCOME_AS: Record<string, InboxAs | null> = { addedOwed: 'owed', credited: 'owed', addedReceived: 'received', settled: 'received', daily: 'daily', moved: 'expense', discarded: null };

function registeredAs(item: IncomeInvoice): InboxAs | null {
  const key = outcomeKeyOf(item);
  if (key === 'attached') return item.outcome?.receivableId ? 'owed' : 'received';
  return key ? (OUTCOME_AS[key] ?? null) : null;
}

export function InvoiceSheet({ profileId, view, items, dailyGroups, filter, onFilter, onOpen, receiptsLibrary, footer }: InvoiceSheetProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toReview = view === 'to-review';
  const rows = useMemo<InboxRow[]>(() => (toReview ? rowsOf(items, dailyGroups, expanded) : items.map((item) => ({ kind: 'item', key: item.id, item }))), [toReview, items, dailyGroups, expanded]);
  const counts = useMemo(() => filterCounts(rows, NO_REFUSALS), [rows]);
  const shown = useMemo(() => (toReview ? rowsInFilter(rows, filter, NO_REFUSALS) : rows), [toReview, rows, filter]);

  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const money = (minor: string | null, currency: IncomeInvoice['fields']['currency']) => (minor === null || !currency ? MISSING : formatDecimal(minorStringToDecimal(minor, currency), currency, language));

  const columns = useMemo<Column<InboxRow>[]>(() => {
    const docTypeLabel = (item: IncomeInvoice) => t(`hosted.invoices.docType.${item.fields.docType ?? 'unknown'}`);
    const choiceOf = (row: InboxRow) => actionOptionsOf(row, { receiptsLibrary })[0] ?? null;
    const stateOf = (item: IncomeInvoice): string | null => {
      if (item.scanStatus === 'PENDING') return t('hosted.invoices.state.checking');
      if (item.reading === 'pending' || item.reading === null) return t('hosted.invoices.state.reading');
      if (item.reading === 'failed') return t('hosted.invoices.state.failed');
      return null;
    };
    const asLabel = (as: InboxAs | null) => (as ? t(`hosted.invoices.as.${as}`) : MISSING);
    return [
      {
        key: 'document',
        header: t('hosted.invoices.columns.document'),
        cell: (row) => {
          if (row.kind === 'group') {
            const date = formatDay(row.day, language);
            return (
              <span className="hp-invoice-group">
                <button type="button" className="hp-invoice-expand press" aria-expanded={row.expanded} aria-label={t('hosted.invoices.daily.expand', { date })} onClick={() => toggle(row.key)}>
                  <span aria-hidden="true" className="hp-invoice-chevron" />
                  {t('hosted.invoices.daily.title', { date })}
                </button>
                <span className="hp-muted">{row.zReport ? t('hosted.invoices.docType.DAILY_SUMMARY') : tp('hosted.invoices.daily.count', row.items.length)}</span>
                {row.rateBasisPoints !== null && <span className="hp-muted">{t('hosted.invoices.daily.rate', { rate: rateText(row.rateBasisPoints) })}</span>}
              </span>
            );
          }
          const { item } = row;
          return (
            <span className={row.groupKey ? 'hp-invoice-kid' : undefined}>
              <InvoicePreviewTrigger profileId={profileId} item={item} onOpen={() => onOpen(item.id)}>
                <span className="hp-invoice-doc-type">{docTypeLabel(item)}</span> <bdi dir="ltr">{item.fields.number ?? item.filename}</bdi>
              </InvoicePreviewTrigger>
            </span>
          );
        },
      },
      {
        key: 'client',
        header: t('hosted.invoices.columns.client'),
        cell: (row) => (row.kind === 'group' ? MISSING : <bdi>{row.item.matchedCustomer?.name ?? row.item.fields.billedToName ?? MISSING}</bdi>),
      },
      {
        key: 'date',
        header: t('hosted.invoices.columns.date'),
        className: 'hp-invoice-col-date',
        cell: (row) => (row.kind === 'group' ? formatDay(row.day, language) : formatDay(row.item.fields.documentDate, language)),
      },
      {
        key: 'total',
        header: t('hosted.invoices.columns.total'),
        numeric: true,
        cell: (row) =>
          row.kind === 'group' ? (
            <span className="hp-invoice-total">
              {money(row.totalMinor, row.currency)}
              {!row.complete && (
                <Badge variant="warning" size="sm">
                  {t('hosted.invoices.daily.incomplete')}
                </Badge>
              )}
            </span>
          ) : (
            money(row.item.fields.grossMinor, row.item.fields.currency)
          ),
      },
      {
        key: 'vat',
        header: t('hosted.invoices.columns.vat'),
        numeric: true,
        className: 'hp-invoice-col-vat',
        cell: (row) => (row.kind === 'group' ? MISSING : money(row.item.fields.vatMinor, row.item.fields.currency)),
      },
      {
        key: 'as',
        header: t('hosted.invoices.columns.as'),
        className: 'hp-invoice-col-as',
        cell: (row) => {
          if (row.kind === 'item' && row.item.status !== 'TO_REVIEW') return asLabel(registeredAs(row.item));
          if (row.kind === 'item' && stateOf(row.item)) return MISSING;
          return asLabel(asOf(row, choiceOf(row)));
        },
      },
      {
        key: 'action',
        header: t('hosted.invoices.columns.action'),
        cell: (row) => {
          if (row.kind === 'item' && row.item.status !== 'TO_REVIEW') {
            const outcome = outcomeKeyOf(row.item);
            return outcome ? t(`hosted.invoices.outcome.${outcome}`) : MISSING;
          }
          const state = row.kind === 'item' ? stateOf(row.item) : null;
          if (state) return <span className="hp-muted">{state}</span>;
          const choice = choiceOf(row);
          return choice ? t(`hosted.invoices.action.${choice}`) : MISSING;
        },
      },
    ];
    // `toggle`, `onOpen` and `money` are fresh each render but only close over stable setters and props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, tp, language, profileId, receiptsLibrary, onOpen]);

  const label = t(`hosted.invoices.view.${toReview ? 'toReview' : view}`);
  return (
    <>
      {toReview && (
        <div className="hp-desk-chips hp-invoice-filters" role="group" aria-label={t('hosted.invoices.filter.label')}>
          {(['all', ...INBOX_FILTERS] as const).map((key) => (
            <button key={key} type="button" className="hp-chip press" aria-pressed={filter === key} onClick={() => onFilter(key)}>
              {t(`hosted.invoices.filter.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <Empty title={t('hosted.invoices.empty.filter')} />
      ) : (
        <HostedTable
          columns={columns}
          rows={shown}
          rowKey={(row) => row.key}
          label={label}
          rowClassName={(row) => (row.kind === 'group' ? 'hp-invoice-group-row' : row.groupKey ? 'hp-invoice-kid-row' : undefined)}
        />
      )}
      {footer}
    </>
  );
}

/** Basis points as the percent a person reads: 1800 → "18", 850 → "8.5". */
function rateText(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const rest = basisPoints % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}
