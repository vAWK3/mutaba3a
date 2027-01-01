import { MadeInCaption } from '../../components/MadeInCaption';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { NotForInvoiceAction } from '../../components/NotForInvoiceAction';
import { issuesElsewhere, useIssuingSetup } from '../../data/issuingQueries';
import { Button } from '../../../components/ui/Button';
import { useNavigate, Navigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import type { Allocation, ChequeRow, Currency, Customer, Payment, Project } from '../../api/client';
import { ClientFilter, DateFilter, FilterBar, MatterFilter } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useExternalInvoiceColumn } from '../../components/ExternalInvoiceColumn';
import { isNarrowed, type PaymentFilters, type PaymentStatusFilter } from '../../data/filters';
import { CAPTURE_UNDO_REASON, canOpenPayment, incomeAffordancesFor } from '../../data/incomeAffordances';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { useCanIssue } from '../../data/issuingAccess';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import { useCustomerDirectory, usePayments, useProjectDirectory } from '../../data/queries';
import { useProjectsV2 } from '../../session/features';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { writerOf, type OfficeWriterOf } from '../client-books/clientBookWriteRules';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { issueStartForDue } from './issueStartForDue';
import { incomeChipTarget, nextStepForReceived } from './incomeViews';
import { useChequesPlace } from '../cheques/chequesPlace';
import { ToClearList } from '../../components/cheques/ToClearList';
import { useChequesOn, useToClear, useToConfirm } from '../../data/chequeQueries';
import { NoMatch, ShowMore, StatusBadge } from './shared';
import { ClosedDate } from '../../components/ClosedMonthNotice';
import { isInClosedMonth } from '../../data/closeRules';
import { CaptureSourceBadge } from '../../components/CaptureSourceBadge';
import type { Language } from '../../../lib/i18n/types';

/**
 * Payments (hosted-portal.md §7.3): what was received, read-only; a row opens
 * to show which receivables it paid. The API has no currency filter, so each
 * payment shows its own currency.
 */

interface PaymentRow {
  id: string;
  /** MUT-1452: received in a closed month. */
  closed: boolean;
  /** MUT-1777: the accountant's office wrote or amended it. */
  writer: OfficeWriterOf | null;
  number: string;
  client: string;
  received: string;
  method: string;
  currency: Currency;
  amount: string;
  unallocated: string;
  status: string;
  /** MUT-596: 'malafat' when Malafat recorded it acting for the person (and 'mcp' for their Claude). */
  captureSource: Payment['captureSource'];
  madeIn: Payment['madeIn'];
  allocations: Allocation[];
  /** MUT-224: the user's own posted capture on a profile they own: its date can be changed. */
  redatable: boolean;
  /** MUT-660: marked not for invoice; the version a mark sends; a document of MTB3A's is on it. */
  notForInvoice: boolean;
  version: number;
  posted: boolean;
  issuedHere: boolean;
}

// MUT-647: a reversed payment takes no invoice issued elsewhere.
const takesExternal = (r: PaymentRow) => r.status === 'POSTED';
const amountOf = (r: PaymentRow) => r.amount;

function shape(items: Payment[], customers: Map<string, Customer>, language: Language, methodLabel: (method: string) => string, redatable: (p: Payment) => boolean, userId: string, closedThrough: string | null, walkInLabel: string): PaymentRow[] {
  return items.map((p) => ({
    id: p.id,
    writer: writerOf({ createdBy: p.createdBy, createdByUserId: p.capturedBy?.userId ?? null }, userId),
    number: p.number,
    client: p.walkIn ? walkInLabel : ((p.customerId ? customers.get(p.customerId)?.name : undefined) ?? '—'),
    received: formatDay(p.receivedOn, language),
    closed: isInClosedMonth(closedThrough, p.receivedOn),
    method: methodLabel(p.method),
    currency: p.currency,
    amount: p.amount,
    unallocated: p.unallocated,
    status: p.status,
    captureSource: p.captureSource,
    madeIn: p.madeIn,
    allocations: p.allocations,
    redatable: redatable(p),
    notForInvoice: p.notForInvoice,
    version: p.version,
    posted: p.status === 'POSTED',
    issuedHere: p.origin === 'issued_document',
  }));
}

interface PaymentsListProps {
  filters: PaymentFilters;
  setFilters: (next: PaymentFilters) => void;
  fixedCustomerId?: string;
  /** The page's Add income button, repeated as the empty state's action (MUT-133). */
  addAction?: ReactNode;
  /** MUT-224: present where the gate offers re-dating; the user's own posted capture then opens `?payment=`. */
  onRedate?: (paymentId: string) => void;
  /** MUT-2761: Income's Reversed state: its own tabs stand above, so the status and cheque chips and the notice go. */
  reversedOnly?: boolean;
}

export function PaymentsList({ filters, setFilters, fixedCustomerId, addAction, onRedate, reversedOnly = false }: PaymentsListProps) {
  const profile = useProfile();
  const userId = useMe().user.id;
  const { writable } = useWriteGate();
  const { t, language } = useLanguage();
  const list = usePayments(profile.id, fixedCustomerId ? { ...filters, customerId: fixedCustomerId } : filters);
  const customers = useCustomerDirectory(profile.id);
  const projectsOn = useProjectsV2();
  const projects = useProjectDirectory(profile.id, undefined, projectsOn ? 'all' : undefined);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const rows = useMemo(
    () =>
      list.data && customers.data
        ? // A capture the person undid is gone, not reversed (as on an entry's payments).
          shape(reversedOnly ? list.data.filter((p) => p.reversalReason !== CAPTURE_UNDO_REASON) : list.data, customers.data, language, (m) => t(`hosted.payments.method.${m}`), (p) => canOpenPayment(profile, p, userId, writable), userId, profile.closedThroughMonth ?? null, t('common.walkInCustomer'))
        : undefined,
    [list.data, customers.data, language, t, profile, userId, writable, reversedOnly],
  );
  // MUT-660: a posted Received with no document of MTB3A's can be marked not for invoice, beside Attach.
  // MUT-1296: not while the profile issues its invoices in another system (the mark only steers To issue); Attach stays.
  const elsewhere = issuesElsewhere(profile);
  const canMark = incomeAffordancesFor(profile, writable).kinds.length > 0 && !elsewhere;
  // MUT-1413: a Received whose receipt is due offers Issue receipt as its next step; the To issue list is what says it is due.
  const setup = useIssuingSetup(profile.id, !elsewhere);
  const canIssue = useCanIssue(profile) && !!setup.data && !elsewhere;
  const due = useDocumentsDue(profile.id, 'to-issue', 0, canIssue);
  const receiptDue = useMemo(() => new Map((due.data?.groups ?? []).flatMap((g) => g.items).filter((i) => i.entry.kind === 'received' && i.issuable).map((i) => [i.entry.id, i])), [due.data]);
  const [issueStart, setIssueStart] = useState<IssueStart | null>(null);
  const navigate = useNavigate();
  const markAction = useCallback(
    (r: PaymentRow) => {
      const item = receiptDue.get(r.id);
      const next = nextStepForReceived({ canIssue, receiptDue: !!item && r.posted });
      return (
        <>
          {next === 'issue-receipt' && item && (
            <Button
              variant="primary"
              size="sm"
              className="hp-row-action"
              data-next-step="issue-receipt"
              data-testid={`issue-receipt-${r.id}`}
              onClick={(event) => {
                event.stopPropagation();
                setIssueStart(issueStartForDue(item, t, 'received_row'));
              }}
            >
              {t(`hosted.issue.offer.${item.kind === 'TAX_INVOICE_RECEIPT' ? 'TAX_INVOICE_RECEIPT' : 'RECEIPT'}`)}
            </Button>
          )}
          {canMark && r.posted && !r.issuedHere && <NotForInvoiceAction kind="received" id={r.id} version={r.version} marked={r.notForInvoice} client={r.client} />}
        </>
      );
    },
    [canMark, canIssue, receiptDue, t],
  );
  const external = useExternalInvoiceColumn('RECEIVED', rows, amountOf, takesExternal, markAction);

  const toggle = useCallback(
    (id: string) =>
      setOpen((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  const columns = useMemo<Column<PaymentRow>[]>(
    () => [
      {
        key: 'number', phone: fixedCustomerId ? 'title' : 'detail',
        header: t('hosted.payments.columns.number'),
        cell: (r) => (
          <span className="hp-expander">
            <button
              type="button"
              className="hp-expand press"
              aria-expanded={open.has(r.id)}
              aria-label={t(open.has(r.id) ? 'hosted.payments.hideAllocations' : 'hosted.payments.showAllocations')}
              onClick={(event) => {
                // MUT-224: the row opens the re-date drawer; the expander only shows where the money went.
                event.stopPropagation();
                toggle(r.id);
              }}
            >
              <span aria-hidden="true">{open.has(r.id) ? '▾' : '▸'}</span>
            </button>
            <span>
              <bdi dir="ltr">{r.number}</bdi>
              <MadeInCaption madeIn={r.madeIn} />
              {r.writer && (
                <>
                  {' '}
                  <OfficeWroteMark writer={r.writer} />
                </>
              )}
            </span>
          </span>
        ),
      },
      ...(fixedCustomerId ? [] : [{ key: 'client', phone: 'title' as const, header: t('hosted.payments.columns.client'), cell: (r: PaymentRow) => r.client }]),
      { key: 'received', phone: 'detail', header: t('hosted.payments.columns.received'), cell: (r) => (r.closed ? <ClosedDate date={r.received} testId="payment-month-closed" /> : r.received) },
      { key: 'method', header: t('hosted.payments.columns.method'), cell: (r) => r.method },
      { key: 'amount', phone: 'amount', header: t('hosted.payments.columns.amount'), numeric: true, cell: (r) => <DecimalAmount value={r.amount} currency={r.currency} /> },
      { key: 'unallocated', header: t('hosted.payments.columns.unallocated'), numeric: true, cell: (r) => <DecimalAmount value={r.unallocated} currency={r.currency} /> },
      { key: 'status', phone: (r) => (r.status === 'REVERSED' ? 'detail' : 'hide'), header: t('hosted.payments.columns.status'), cell: (r) => (
          <span className="hp-badges">
            <StatusBadge family="payment" status={r.status} />
            <CaptureSourceBadge source={r.captureSource} />
          </span>
        ),
      },
      ...(external.column ? [external.column] : []),
    ],
    [t, fixedCustomerId, open, toggle, external.column],
  );

  const status = filters.status ?? 'ALL';
  const patch = (change: Partial<PaymentFilters>) => setFilters({ ...filters, ...change });

  // MUT-1415: Received › To clear, the cheques still to clear (a chip beside All; the list takes the table's place).
  // MUT-2549: with the Cheques page the To clear chip is gone from here, and its old address opens that page.
  const chequesPlace = useChequesPlace(profile);
  const chequesOn = useChequesOn() && !fixedCustomerId && !chequesPlace && !reversedOnly;
  const toClear = useToClear(profile.id, 'RECEIVED', chequesOn);
  const clearing = chequesOn && filters.toClear === true;
  const toConfirm = useToConfirm(profile.id, chequesOn && writable);
  const toClearCount = (toClear.data?.length ?? 0) + (toConfirm.data?.filter((i) => i.classifiedAs !== 'CHEQUE_ISSUED').length ?? 0);
  const chequeChips = chequesOn ? (
    <SegmentedTabs<'all' | 'toClear'>
      label={t('hosted.cheques.toClear')}
      options={[
        { value: 'all', label: t('hosted.filters.all') },
        { value: 'toClear', label: toClearCount > 0 ? t('hosted.cheques.toClearCount', { count: toClearCount }) : t('hosted.cheques.toClear') },
      ]}
      value={clearing ? 'toClear' : 'all'}
      onChange={(next) => setFilters(next === 'toClear' ? { toClear: true } : {})}
    />
  ) : null;
  if (chequesPlace && !fixedCustomerId && filters.toClear === true) return <Navigate to={`/p/${profile.id}/cheques` as never} replace />;
  if (clearing) {
    return (
      <>
        <ReadOnlyNotice profile={profile} />
        <FilterBar>{chequeChips}</FilterBar>
        <ToClearList
          profileId={profile.id}
          profile={profile}
          direction="RECEIVED"
          today={todayInZone(profile.timezone)}
          writable={writable}
          from="in"
          {...(onRedate ? { onOpen: (row: ChequeRow) => row.opens?.kind === 'PAYMENT' && onRedate(row.opens.id) } : {})}
          onOpenAfter={() => {
            const target = incomeChipTarget(profile.id, 'owed');
            void navigate({ to: target.to, search: target.search } as never);
          }}
        />
      </>
    );
  }

  return (
    <>
      {!reversedOnly && <ReadOnlyNotice profile={profile} />}
      {issueStart && (
        <IssueDocumentDrawer
          profile={profile}
          start={issueStart}
          onClose={() => setIssueStart(null)}
          onIssued={(doc) => {
            setIssueStart(null);
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never);
          }}
        />
      )}
      <FilterBar>
        {chequeChips}
        {!reversedOnly && (
          <SegmentedTabs<PaymentStatusFilter>
            options={[
              { value: 'ALL', label: t('hosted.filters.all') },
              { value: 'POSTED', label: t('hosted.status.payment.POSTED') },
              { value: 'REVERSED', label: t('hosted.status.payment.REVERSED') },
            ]}
            value={status}
            onChange={(next) => patch({ status: next === 'ALL' ? undefined : next })}
          />
        )}
        {!fixedCustomerId && <ClientFilter value={filters.customerId} options={customers.data} onChange={(customerId) => patch({ customerId })} />}
        {projectsOn && <MatterFilter value={filters.projectId} options={projects.data} onChange={(projectId) => patch({ projectId })} />}
        <DateFilter label={t('hosted.payments.receivedFrom')} value={filters.receivedFrom} onChange={(receivedFrom) => patch({ receivedFrom })} />
        <DateFilter label={t('hosted.payments.receivedTo')} value={filters.receivedTo} onChange={(receivedTo) => patch({ receivedTo })} />
      </FilterBar>
      <QueryView
        queries={[list, customers, projects]}
        data={rows && projects.data ? { rows, projects: projects.data } : undefined}
        // Undone captures are left out here, so a page of nothing else still has older ones to show.
        isEmpty={({ rows: r }) => r.length === 0 && !list.hasNextPage}
        empty={
          isNarrowed(filters, reversedOnly ? { status: 'REVERSED' } : {}) ? (
            <NoMatch onClear={() => setFilters({})} />
          ) : (
            <Empty title={t(reversedOnly ? 'hosted.moneyPages.nothing' : 'hosted.payments.empty.title')} action={addAction} />
          )
        }
      >
        {({ rows: r, projects: matters }) => (
          <>
            <HostedTable
              label={t('hosted.payments.title')}
              columns={columns}
              rows={r}
              rowKey={(row) => row.id}
              detail={(row) => (open.has(row.id) ? <Allocations row={row} matters={matters} /> : null)}
              onRowClick={onRedate ? (row) => onRedate(row.id) : undefined}
              // The first cell holds the expander, and a button can't nest a button (eng review R5).
              linkColumn="received"
              canOpen={(row) => row.redatable}
              onRowFileDrop={external.onRowFileDrop}
              canDropFile={external.canDropFile}
            />
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      {external.drawer}
    </>
  );
}

function Allocations({ row, matters }: { row: PaymentRow; matters: Map<string, Project> }) {
  const { t } = useLanguage();
  if (row.allocations.length === 0) return <p className="hp-muted">{t('hosted.payments.allocations.none')}</p>;
  return (
    <table className="table hp-subtable" aria-label={t('hosted.payments.allocations.title')}>
      <thead>
        <tr>
          <th scope="col">{t('hosted.payments.allocations.matter')}</th>
          <th scope="col" className="hp-num">
            {t('hosted.payments.allocations.amount')}
          </th>
          <th scope="col" className="hp-num">
            {t('hosted.payments.allocations.remaining')}
          </th>
        </tr>
      </thead>
      <tbody>
        {row.allocations.map((a) => (
          <tr key={a.id}>
            <td>{matters.get(a.projectId)?.name ?? '—'}</td>
            <td className="hp-num">
              <DecimalAmount value={a.amount} currency={row.currency} />
            </td>
            <td className="hp-num">
              <DecimalAmount value={a.receivableOutstanding} currency={row.currency} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
