import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { EmailSourceMark } from '../EmailSourceMark';
import { useTp } from '../../../lib/i18n/plural';
import type { IncomeInvoice, IncomeInvoiceDailyGroup } from '../../api/client';
import { approveItemOf, approveSummary, asOf, actionOptionsOf, buildApproveBatches, checkedByDefault, dailyTotalOf, filterCounts, INBOX_FILTERS, outcomeKeyOf, rowsInFilter, rowsOf, type ApproveUnit, type FilterContext, type InboxAs, type InboxChoice, type InboxFilter, type InboxRow } from '../../data/invoiceInbox';
import { useApproveIncomeInvoices } from '../../data/incomeInvoiceQueries';
import { useToast } from '../Toast';
import { InvoiceCell } from './InvoiceCell';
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
  /** Checkboxes, cell edits, the action choice and Approve checked: To review on a writable profile. */
  writable: boolean;
  online: boolean;
}

const MISSING = '—';

const OUTCOME_AS: Record<string, InboxAs | null> = { addedOwed: 'owed', credited: 'owed', addedReceived: 'received', settled: 'received', daily: 'daily', moved: 'expense', discarded: null };

function registeredAs(item: IncomeInvoice): InboxAs | null {
  const key = outcomeKeyOf(item);
  if (key === 'attached') return item.outcome?.receivableId ? 'owed' : 'received';
  return key ? (OUTCOME_AS[key] ?? null) : null;
}

const nameOf = (row: InboxRow, dayTitle: (day: string) => string) => (row.kind === 'group' ? dayTitle(row.day) : (row.item.fields.number ?? row.item.filename));
const isKid = (row: InboxRow) => row.kind === 'item' && row.groupKey !== undefined;
const ROW_CHECK = '[data-row-check]';

export function InvoiceSheet({ profileId, view, items, dailyGroups, filter, onFilter, onOpen, receiptsLibrary, footer, writable, online }: InvoiceSheetProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const approve = useApproveIncomeInvoices(profileId);
  const tableRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  /** What the person checked or unchecked; every other row follows `checkedByDefault`. */
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  /** The action the person chose, by row key (a kid's In the total / Leave out by its id). */
  const [choices, setChoices] = useState<ReadonlyMap<string, InboxChoice>>(new Map());
  /** The last approval's refusals, by row key (a day by its group key). */
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const toReview = view === 'to-review';
  const editable = toReview && writable;
  const ctx = useMemo<FilterContext>(() => ({ refused }), [refused]);
  const rows = useMemo<InboxRow[]>(() => (toReview ? rowsOf(items, dailyGroups, expanded) : items.map((item) => ({ kind: 'item', key: item.id, item }))), [toReview, items, dailyGroups, expanded]);
  const counts = useMemo(() => filterCounts(rows, ctx), [rows, ctx]);
  const shown = useMemo(() => (toReview ? rowsInFilter(rows, filter, ctx) : rows), [toReview, rows, filter, ctx]);

  const choiceOf = (row: InboxRow): InboxChoice | null => choices.get(row.key) ?? actionOptionsOf(row, { receiptsLibrary })[0] ?? null;
  const reading = (row: InboxRow) => row.kind === 'item' && (row.item.reading !== 'done' || row.item.scanStatus === 'PENDING') && row.item.reading !== 'failed';
  const checkable = (row: InboxRow) => editable && !isKid(row) && !reading(row) && choiceOf(row) !== null;
  const isChecked = (row: InboxRow) => checkable(row) && (overrides.get(row.key) ?? (refused.has(row.key) || checkedByDefault(row)));
  const checkedRows = rows.filter(isChecked);
  const leftOut = new Set([...choices].filter(([, choice]) => choice === 'leaveOut').map(([id]) => id));
  const dayTitle = (day: string) => t('hosted.invoices.daily.title', { date: formatDay(day, language) });

  const setChecked = (key: string, on: boolean) => setOverrides((current) => new Map(current).set(key, on));
  const choose = (key: string, choice: InboxChoice) => setChoices((current) => new Map(current).set(key, choice));

  const unitOf = (row: InboxRow): ApproveUnit | null => {
    if (row.kind === 'group') {
      const total = dailyTotalOf(row, leftOut);
      return total.ids.length > 0 ? { kind: 'daily', total } : null;
    }
    const choice = choiceOf(row);
    if (!choice) return null;
    if (choice === 'move') return { kind: 'move', id: row.item.id };
    return { kind: 'item', item: approveItemOf(row.item, choice, { allowDuplicate: choice === 'registerAnyway' }) };
  };

  const approveChecked = async () => {
    const { requests, moves } = buildApproveBatches(checkedRows.map(unitOf).filter((u): u is ApproveUnit => u !== null));
    setProgress({ done: 0, total: requests.length + moves.length });
    const run = await approve.mutateAsync({ requests, moves, onProgress: (done, total) => setProgress({ done, total }) });
    setProgress(null);
    const groupOf = new Map(rows.flatMap((row) => (row.kind === 'group' ? row.ids.map((id) => [id, row.key] as const) : [])));
    const next = new Map<string, string>();
    for (const result of run.results) if (result.status === 'refused') next.set(groupOf.get(result.id) ?? result.id, result.reason ?? 'general');
    setRefused(next);
    const summary = approveSummary(run.results, run.moved.length)
      .map(([part, count]) => t(`hosted.invoices.summary.${part}`, { count }))
      .join(' · ');
    if (summary) showToast(summary, { tone: 'info' });
    if (run.error) showToast(t('hosted.invoices.refusal.general'));
  };

  /** J / K and the arrows move between rows; Enter or O opens one; X opens a day. Typing in a cell is left alone. */
  const onRowKey = (row: InboxRow) => (event: KeyboardEvent<HTMLInputElement>) => {
    const boxes = Array.from(tableRef.current?.querySelectorAll<HTMLInputElement>(ROW_CHECK) ?? []);
    const at = boxes.indexOf(event.currentTarget);
    const key = event.key.toLowerCase();
    const go = (to: number) => {
      event.preventDefault();
      boxes[Math.max(0, Math.min(boxes.length - 1, to))]?.focus();
    };
    if (key === 'j' || key === 'arrowdown') go(at + 1);
    else if (key === 'k' || key === 'arrowup') go(at - 1);
    else if (key === 'enter' || key === 'o' || (key === 'x' && row.kind === 'group')) {
      event.preventDefault();
      if (row.kind === 'group') toggle(row.key);
      else if (key !== 'x') onOpen(row.item.id);
    }
  };

  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const money = (minor: string | null, currency: IncomeInvoice['fields']['currency']) => (minor === null || !currency ? MISSING : formatDecimal(minorStringToDecimal(minor, currency), currency, language));

  // Rebuilt each render: the cells read the checks, choices and refusals (a 500-row sheet renders text buttons only).
  const columns = ((): Column<InboxRow>[] => {
    const docTypeLabel = (item: IncomeInvoice) => t(`hosted.invoices.docType.${item.fields.docType ?? 'unknown'}`);
    const choiceOf = (row: InboxRow) => actionOptionsOf(row, { receiptsLibrary })[0] ?? null;
    const stateOf = (item: IncomeInvoice): string | null => {
      if (item.scanStatus === 'PENDING') return t('hosted.invoices.state.checking');
      if (item.reading === 'pending' || item.reading === null) return t('hosted.invoices.state.reading');
      // MUT-1297: an emailed copy with no attachment is its body, never read.
      if (item.reading === 'failed') return t(item.readFailReason === 'no_attachment' ? 'hosted.invoices.state.noAttachment' : 'hosted.invoices.state.failed');
      return null;
    };
    const asLabel = (as: InboxAs | null) => (as ? t(`hosted.invoices.as.${as}`) : MISSING);
    const selectColumn: Column<InboxRow> = {
      key: 'select', phone: 'lead',
      header: t('hosted.invoices.columns.select'),
      cell: (row) =>
        checkable(row) ? (
          <input
            type="checkbox"
            className="hp-invoice-check"
            data-row-check
            checked={isChecked(row)}
            onChange={(event) => setChecked(row.key, event.target.checked)}
            onKeyDown={onRowKey(row)}
            aria-label={t('hosted.invoices.select.row', { name: nameOf(row, dayTitle) })}
          />
        ) : null,
    };
    const edit = (row: InboxRow, field: 'number' | 'documentDate' | 'grossMinor' | 'vatMinor', label: string, shownValue: ReactNode) =>
      editable && row.kind === 'item' && !reading(row) ? (
        <InvoiceCell profileId={profileId} item={row.item} field={field} label={t('hosted.invoices.cell.edit', { field: label, name: nameOf(row, dayTitle) })}>
          {shownValue}
        </InvoiceCell>
      ) : (
        shownValue
      );
    return [
      ...(editable ? [selectColumn] : []),
      {
        key: 'document', phone: 'title',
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
              {item.source === 'email' && <EmailSourceMark label={t('hosted.emailIn.fromEmail')} />}
              {editable && !reading(row) && (
                <InvoiceCell profileId={profileId} item={item} field="number" label={t('hosted.invoices.cell.edit', { field: t('hosted.invoices.review.number'), name: nameOf(row, dayTitle) })} compact />
              )}
            </span>
          );
        },
      },
      {
        key: 'client', phone: (row) => (row.kind === 'group' ? 'hide' : 'detail'),
        header: t('hosted.invoices.columns.client'),
        cell: (row) => (row.kind === 'group' ? MISSING : <bdi>{row.item.matchedCustomer?.name ?? row.item.fields.billedToName ?? MISSING}</bdi>),
      },
      {
        key: 'date', phone: 'detail',
        header: t('hosted.invoices.columns.date'),
        className: 'hp-invoice-col-date',
        cell: (row) => (row.kind === 'group' ? formatDay(row.day, language) : edit(row, 'documentDate', t('hosted.invoices.review.date'), formatDay(row.item.fields.documentDate, language))),
      },
      {
        key: 'total', phone: 'amount',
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
            edit(row, 'grossMinor', t('hosted.invoices.review.gross'), money(row.item.fields.grossMinor, row.item.fields.currency))
          ),
      },
      {
        key: 'vat',
        header: t('hosted.invoices.columns.vat'),
        numeric: true,
        className: 'hp-invoice-col-vat',
        cell: (row) => (row.kind === 'group' ? MISSING : edit(row, 'vatMinor', t('hosted.invoices.review.vat'), money(row.item.fields.vatMinor, row.item.fields.currency))),
      },
      {
        key: 'as', phone: 'detail',
        header: t('hosted.invoices.columns.as'),
        className: 'hp-invoice-col-as',
        cell: (row) => {
          if (row.kind === 'item' && row.item.status !== 'TO_REVIEW') return asLabel(registeredAs(row.item));
          if (row.kind === 'item' && stateOf(row.item)) return MISSING;
          return asLabel(asOf(row, choiceOf(row)));
        },
      },
      {
        key: 'action', phone: 'detail',
        header: t('hosted.invoices.columns.action'),
        cell: (row) => {
          if (row.kind === 'item' && row.item.status !== 'TO_REVIEW') {
            const outcome = outcomeKeyOf(row.item);
            return outcome ? t(`hosted.invoices.outcome.${outcome}`) : MISSING;
          }
          const state = row.kind === 'item' ? stateOf(row.item) : null;
          if (state) return <span className="hp-muted">{state}</span>;
          const choice = choiceOf(row);
          if (!choice) return MISSING;
          const reason = refused.get(row.key);
          const options = actionOptionsOf(row, { receiptsLibrary });
          return (
            <span className="hp-invoice-action">
              {editable && options.length > 1 ? (
                <select className="input hp-invoice-select" value={choice} onChange={(event) => choose(row.key, event.target.value as InboxChoice)} aria-label={t('hosted.invoices.action.label', { name: nameOf(row, dayTitle) })}>
                  {options.map((option) => (
                    <option key={option} value={option}>
                      {t(`hosted.invoices.action.${option}`)}
                    </option>
                  ))}
                </select>
              ) : (
                t(`hosted.invoices.action.${choice}`)
              )}
              {reason && <span className="hp-invoice-refused">{t(`hosted.invoices.refusal.${reason}`)}</span>}
            </span>
          );
        },
      },
    ];
  })();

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
        <div ref={tableRef}>
          <HostedTable
            columns={columns}
            rows={shown}
            rowKey={(row) => row.key}
            label={label}
            rowClassName={(row) => [row.kind === 'group' ? 'hp-invoice-group-row' : isKid(row) ? 'hp-invoice-kid-row' : undefined, refused.has(row.key) ? 'hp-invoice-refused-row' : undefined].filter(Boolean).join(' ') || undefined}
          />
        </div>
      )}
      {footer}
      {editable && checkedRows.length > 0 && (
        <div className="hp-invoice-approve-bar">
          <span>{tp('hosted.invoices.approveBar.selected', checkedRows.length)}</span>
          <span className="hp-invoice-keys hp-muted" aria-hidden="true">
            <kbd className="kbd">J</kbd> <kbd className="kbd">K</kbd> {t('hosted.invoices.approveBar.move')} · <kbd className="kbd">Space</kbd> {t('hosted.invoices.approveBar.check')} · <kbd className="kbd">Enter</kbd> {t('hosted.invoices.approveBar.open')}
          </span>
          {progress && (
            <span role="status" className="hp-muted">
              {t('hosted.invoices.approveBar.progress', progress)}
            </span>
          )}
          <Button variant="primary" onClick={() => void approveChecked()} disabled={approve.isPending || !online} aria-busy={approve.isPending || undefined}>
            {t('hosted.invoices.approveBar.approve', { count: checkedRows.length })}
          </Button>
        </div>
      )}
    </>
  );
}

/** Basis points as the percent a person reads: 1800 → "18", 850 → "8.5". */
function rateText(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const rest = basisPoints % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}
