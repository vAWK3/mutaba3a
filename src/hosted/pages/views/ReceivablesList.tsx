import { MadeInCaption } from '../../components/MadeInCaption';
import { BouncedChequeFacts } from '../../components/cheques/BouncedChequeFacts';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { NotForInvoiceAction } from '../../components/NotForInvoiceAction';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { isolateAmount } from '../../../lib/utils';
import type { Currency, Customer, HostedProfile, Project, Receivable } from '../../api/client';
import { ClientFilter, CurrencyFilter, DateFilter, FilterBar, MatterFilter } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { EmptyGuide } from '../../components/emptyGuide/EmptyGuide';
import type { EmptyGuideState } from '../../components/emptyGuide/useEmptyGuide';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useExternalInvoiceColumn } from '../../components/ExternalInvoiceColumn';
import { DEFAULT_RECEIVABLE_STATUS, isNarrowed, type ReceivableFilters, type ReceivableStatusFilter } from '../../data/filters';
import { canOpenOwed, cancelledRest, isCancelledOwed, isSettleable } from '../../data/incomeAffordances';
import { SETTLE_BUTTON_ATTR } from '../../components/IncomeDrawerHost';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { useSetupHint } from '../../components/setupHint';
import { issueFirstOn } from '../../data/issueFirst';
import { offers } from '../../data/jurisdiction';
import { issuesElsewhere, issuingEligible, useIssuer, useIssuingSetup } from '../../data/issuingQueries';
import { useCustomerDirectory, useProjectDirectory, useReceivables } from '../../data/queries';
import { CollectionRowActions } from '../../components/collections/CollectionRowActions';
import { RemindButton } from '../../components/reminders/RemindButton';
import { RemindedMark } from '../../components/reminders/RemindedMark';
import { canRemind, remindersOn } from '../../data/reminderRules';
import { ReceivablesByCustomer } from './ReceivablesByCustomer';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { writerOf, type OfficeWriterOf } from '../client-books/clientBookWriteRules';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { nextStepForOwed } from './incomeViews';
import { ClosedDate } from '../../components/ClosedMonthNotice';
import { isInClosedMonth } from '../../data/closeRules';
import { NoMatch, ShowMore, StatusBadge } from './shared';
import type { Language } from '../../../lib/i18n/types';

/**
 * Receivables (hosted-portal.md §7.3): what each client owes. Open by default.
 * Also the client-detail Receivables tab, with the client fixed. On the
 * signed-in user's personal profile (MUT-133) an open Owed row offers Record
 * payment in a sticky end column; the page that mounts the list owns the
 * drawer, so the list only reports which row was picked (eng review R1).
 */

interface ReceivableRow {
  restCancelled: string | null;
  id: string;
  /** MUT-1452: dated in a closed month. */
  closed: boolean;
  /** MUT-1777: the accountant's office wrote or amended it. */
  writer: OfficeWriterOf | null;
  client: string;
  matter: string;
  /** MUT-224: the entry's own date (postingDate), so a re-dated entry visibly moves. */
  date: string;
  due: string;
  currency: Currency;
  gross: string;
  paid: string;
  outstanding: string;
  status: string;
  settleable: boolean;
  redatable: boolean;
  /** MUT-647: MTB3A issued this entry's document, so no invoice issued elsewhere is attached to it. */
  issuedHere: boolean;
  /** MUT-648 (E4): an Owed recorded here, in shekels, with no document yet: it can take a tax invoice. */
  issuable: boolean;
  customerId: string;
  title: string | null;
  /** MUT-1825: the day this Owed was raised for a bounced cheque (its tag "Cheque bounced · date"); null on every other. */
  bouncedOn: string | null;
  /** MUT-2216: that cheque, for the reason, day and fee recorded when it bounced. */
  bouncedChequeId: string | null;
  /** MUT-660: marked not for invoice, and the version a mark sends (If-Match). */
  notForInvoice: boolean;
  version: number;
  madeIn: Receivable['madeIn'];
  /** MUT-2212: past its due date (the server's OVERDUE), and when the customer was last reminded. */
  late: boolean;
  lastRemindedAt: string | null;
}

const takesExternal = (r: ReceivableRow) => !r.issuedHere;
const grossOf = (r: ReceivableRow) => r.gross;

function shape(items: Receivable[], customers: Map<string, Customer>, projects: Map<string, Project>, language: Language, profile: HostedProfile, userId: string, writable: boolean, walkInLabel: string): ReceivableRow[] {
  return items.map((r) => ({
    id: r.id,
    writer: writerOf({ createdBy: r.createdBy, createdByUserId: r.capturedByUserId }, userId),
    client: r.walkIn ? walkInLabel : (customers.get(r.customerId)?.name ?? '—'),
    matter: (r.projectId ? projects.get(r.projectId)?.name : undefined) ?? '—',
    date: formatDay(r.postingDate, language),
    closed: isInClosedMonth(profile.closedThroughMonth, r.postingDate),
    due: formatDay(r.dueDate, language),
    currency: r.currency,
    gross: r.gross,
    paid: r.paid,
    outstanding: r.outstanding,
    // MUT-453: credited in full with nothing paid reads Cancelled, not Paid.
    status: r.writtenOff ? 'WRITTEN_OFF' : isCancelledOwed(r) ? 'CANCELLED' : r.status,
    restCancelled: cancelledRest(r),
    settleable: isSettleable(r, profile),
    // MUT-453: opens to change its date, to correct it, or to show its payments and credits.
    redatable: canOpenOwed(profile, r, userId, writable),
    issuedHere: r.origin === 'ISSUED_DOCUMENT',
    // The server takes over only an Owed recorded by hand, with nothing paid or credited (review fix).
    issuable: r.origin === 'ADJUSTMENT' && (r.currency === 'ILS' || !offers(profile, 'STATUTORY_VAT')) && r.paid === '0.00' && r.credited === '0.00',
    customerId: r.customerId,
    title: r.title,
    bouncedOn: r.bouncedChequeId ? formatDay(r.postingDate, language) : null,
    bouncedChequeId: r.bouncedChequeId ?? null,
    notForInvoice: r.notForInvoice,
    version: r.version,
    madeIn: r.madeIn,
    late: r.status === 'OVERDUE',
    lastRemindedAt: r.lastRemindedAt ?? null,
  }));
}

/** MUT-2212: the Owed list as documents (default) or grouped by customer; remembered per person on this device. */
type OwedView = 'documents' | 'customer';
const owedViewKey = (userId: string) => `mutaba3a-owed-view:${userId}`;
function readOwedView(userId: string): OwedView {
  try {
    return window.localStorage.getItem(owedViewKey(userId)) === 'customer' ? 'customer' : 'documents';
  } catch {
    return 'documents';
  }
}
function writeOwedView(userId: string, view: OwedView): void {
  try {
    window.localStorage.setItem(owedViewKey(userId), view);
  } catch {
    /* private mode: the view is simply not remembered */
  }
}

interface ReceivablesListProps {
  filters: ReceivableFilters;
  setFilters: (next: ReceivableFilters) => void;
  fixedCustomerId?: string;
  /** Present only where the gate offers settling: adds the Record payment column. */
  onRecordPayment?: (receivableId: string) => void;
  /** The page's Add income button, repeated as the empty state's action. */
  addAction?: ReactNode;
  /** MUT-224: present where the gate offers re-dating; an Owed row then opens `?income=` (row-link, MUT-194). */
  onRedate?: (receivableId: string) => void;
}

/** MUT-823: the phone row's one figure: what is still owed, or the whole amount once nothing is. */
function amountIsGross(row: ReceivableRow): boolean {
  return !/[1-9]/.test(row.outstanding);
}

export function ReceivablesList({ filters, setFilters, fixedCustomerId, onRecordPayment, addAction, onRedate }: ReceivablesListProps) {
  const profile = useProfile();
  const userId = useMe().user.id;
  const { writable } = useWriteGate();
  const { t, language } = useLanguage();
  const features = useMe().user.features;
  // MUT-2212: Remind on a late row (owner, flag on); the Documents · By customer switch is remembered per person.
  const remindable = canRemind(profile, writable, features);
  const [view, setViewState] = useState<OwedView>(() => readOwedView(userId));
  const setView = (next: OwedView) => {
    setViewState(next);
    writeOwedView(userId, next);
  };
  const effective = fixedCustomerId ? { ...filters, customerId: fixedCustomerId } : filters;
  const list = useReceivables(profile.id, effective);
  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');

  const walkInLabel = t('common.walkInCustomer');
  const rows = useMemo(
    () => (list.data && customers.data && projects.data ? shape(list.data, customers.data, projects.data, language, profile, userId, writable, walkInLabel) : undefined),
    [list.data, customers.data, projects.data, language, profile, userId, writable, walkInLabel],
  );

  // MUT-648 (E4): where issuing is open, an Owed with no document yet offers its tax invoice.
  // MUT-1296: none of it (Issue, Finish setup, Not for invoice) while the profile issues its invoices in another system;
  // Attach (MUT-647) stays.
  const elsewhere = issuesElsewhere(profile);
  const setup = useIssuingSetup(profile.id, issuingEligible(profile, useMe()) && !elsewhere);
  const issuer = useIssuer(profile.id, !!setup.data?.canIssue);
  const guideState: EmptyGuideState = !rows || [list, customers, projects].some((q) => q.isPending || q.isError) || isNarrowed(filters) ? 'unknown' : rows.length > 0 ? 'data' : 'empty';
  const canIssue = writable && !elsewhere && !!setup.data?.canIssue && issuer.data != null && issuer.data.dealerType !== 'EXEMPT';
  // MUT-1413: the one step that moves a row on is its primary button; the others stay beside it.
  const nextOf = useCallback((r: ReceivableRow) => nextStepForOwed({ canIssue, issuable: r.issuable, notForInvoice: r.notForInvoice, settleable: r.settleable }), [canIssue]);
  // MUT-722: while the setup can't issue yet, Issue's spot says "Finish setup to issue" and opens the setup there.
  const setupHint = useSetupHint(profile);
  const finishSetup = writable && !elsewhere && setupHint.due;
  const [issueStart, setIssueStart] = useState<IssueStart | null>(null);
  const issueFirst = issueFirstOn(useMe().user.features);
  const navigate = useNavigate();
  // MUT-648 (E4): an Owed with no document yet offers its tax invoice, in the Document column beside Attach (MUT-647);
  // an entry with an invoice issued elsewhere attached offers neither.
  const issueOffer = useCallback(
    (r: ReceivableRow) => (
      <>
      {canIssue && r.issuable && !r.notForInvoice ? (
        <Button
          variant={nextOf(r) === 'issue' ? 'primary' : 'ghost'}
          size="sm"
          className="hp-row-action"
          data-next-step={nextOf(r) === 'issue' ? 'issue' : undefined}
          data-testid={`issue-from-${r.id}`}
          onClick={(event) => {
            event.stopPropagation();
            // MUT-2141: with issue first on the type is the suggestion, limited to what an Owed may become (an exempt dealer never gets a tax invoice).
            setIssueStart({
              ...(issueFirst ? { from: 'owed_row' as const } : { docType: 'TAX_INVOICE' as const }),
              customerId: r.customerId,
              fromEntry: { kind: 'owed', id: r.id },
              pricesIncludeVat: true,
              lines: [{ description: r.title?.trim() || t('hosted.issue.offer.line'), kind: 'SERVICE', quantity: '1', unitPrice: r.gross, discount: '', pricesIncludeVat: true }],
            });
          }}
        >
          {issueFirst ? t('hosted.issueFirst.issueDocument') : t('hosted.issue.offer.TAX_INVOICE')}
        </Button>
      ) : finishSetup && r.issuable && !r.notForInvoice && setupHint.malafat ? (
        // MUT-727 (U5): on a Malafat firm Issue's place says what is missing there; it opens the drawer in that state.
        <Button
          variant="ghost"
          size="sm"
          className="hp-row-action"
          data-testid={`missing-in-malafat-${r.id}`}
          onClick={(event) => {
            event.stopPropagation();
            setIssueStart({
              docType: 'TAX_INVOICE',
              customerId: r.customerId,
              fromEntry: { kind: 'owed', id: r.id },
              pricesIncludeVat: true,
              lines: [{ description: r.title?.trim() || t('hosted.issue.offer.line'), kind: 'SERVICE', quantity: '1', unitPrice: r.gross, discount: '', pricesIncludeVat: true }],
            });
          }}
        >
          {t('hosted.malafat.missingInMalafat')}
        </Button>
      ) : finishSetup && r.issuable && !r.notForInvoice ? (
        <Link
          className="hp-link hp-row-action"
          data-testid={`finish-setup-${r.id}`}
          to={`/p/${profile.id}/you/invoicing` as never}
          search={{ step: setupHint.step } as never}
          onClick={(event) => event.stopPropagation()}
        >
          {t('hosted.issue.setupHint.finish')}
        </Link>
      ) : null}
      {/* MUT-660: an Owed recorded here, with no document of MTB3A's, can be marked not for invoice. */}
      {canIssue && !r.issuedHere ? (
        <NotForInvoiceAction kind="owed" id={r.id} version={r.version} marked={r.notForInvoice} client={r.client} />
      ) : r.notForInvoice ? (
        // MUT-1652 (D14): the No document chip shows wherever the mark is, with Needs a document for whoever may write
        // (also while the profile issues elsewhere: the entry goes to To attach).
        <NotForInvoiceAction kind="owed" id={r.id} version={r.version} marked client={r.client} chipOnly={!(writable && elsewhere && !r.issuedHere)} />
      ) : null}
      </>
    ),
    [canIssue, finishSetup, profile.id, setupHint.step, setupHint.malafat, t, nextOf, writable, elsewhere, issueFirst],
  );
  const external = useExternalInvoiceColumn('OWED', rows, grossOf, takesExternal, issueOffer);
  const columns = useMemo<Column<ReceivableRow>[]>(
    () => [
      ...(fixedCustomerId ? [] : [{ key: 'client', phone: 'title' as const, header: t('hosted.receivables.columns.client'), cell: (r: ReceivableRow) => r.client }]),
      {
        key: 'matter', phone: fixedCustomerId ? 'title' : 'detail',
        header: t('hosted.receivables.columns.matter'),
        cell: (r) => (
          <>
            {r.matter}
            <MadeInCaption madeIn={r.madeIn} />
            {r.bouncedOn && (
              <>
                {' '}
                <Badge variant="overdue" size="sm" data-testid="owed-bounced">
                  {t('hosted.cheques.fromBounce', { date: r.bouncedOn })}
                </Badge>
              </>
            )}
            {r.bouncedChequeId && <BouncedChequeFacts profileId={profile.id} chequeId={r.bouncedChequeId} />}
            {r.writer && (
              <>
                {' '}
                <OfficeWroteMark writer={r.writer} />
              </>
            )}
          </>
        ),
      },
      {
        key: 'date',
        phone: 'detail',
        header: t('hosted.receivables.columns.date'),
        cell: (r) => (r.closed ? <ClosedDate date={r.date} testId="owed-month-closed" /> : r.date),
      },
      { key: 'due', header: t('hosted.receivables.columns.due'), cell: (r) => r.due },
      { key: 'gross', phone: (r) => (amountIsGross(r) ? 'amount' : 'hide'), header: t('hosted.receivables.columns.gross'), numeric: true, cell: (r) => <DecimalAmount value={r.gross} currency={r.currency} /> },
      { key: 'paid', header: t('hosted.receivables.columns.paid'), numeric: true, cell: (r) => <DecimalAmount value={r.paid} currency={r.currency} /> },
      { key: 'outstanding', phone: (r) => (amountIsGross(r) ? 'hide' : 'amount'), header: t('hosted.receivables.columns.outstanding'), numeric: true, cell: (r) => <DecimalAmount value={r.outstanding} currency={r.currency} /> },
      {
        key: 'status',
        phone: (r) => (r.restCancelled || ['PENDING', 'DUE', 'OVERDUE', 'VOID', 'CANCELLED', 'WRITTEN_OFF'].includes(r.status) ? 'detail' : 'hide'),
        header: t('hosted.receivables.columns.status'),
        cell: (r) => (
          <>
            <StatusBadge family="item" status={r.status} />
            {r.restCancelled && (
              <span className="hp-option-sub" data-testid="owed-rest-cancelled">
                {t('hosted.correct.restCancelled', { amount: isolateAmount(formatDecimal(r.restCancelled, r.currency, language)) })}
              </span>
            )}
          </>
        ),
      },
      ...(external.column ? [external.column] : []),
      ...(onRecordPayment || remindable
        ? [
            {
              key: 'actions',
              header: t('hosted.settle.actions'),
              stickyEnd: true,
              cell: (r: ReceivableRow) => (
                <>
                  {r.late && remindable && <RemindedMark at={r.lastRemindedAt} />}
                  <CollectionRowActions profile={profile} customerId={r.customerId} customerName={r.client} currency={r.currency} late={r.late}>
                    {r.late && remindable && <RemindButton profile={profile} customerId={r.customerId} customerName={r.client} currency={r.currency} place="owed_row" />}
                  </CollectionRowActions>
                  {onRecordPayment && r.settleable ? (
                  <Button
                    variant={nextOf(r) === 'record-payment' ? 'primary' : 'secondary'}
                    size="sm"
                    className="hp-row-action"
                    data-next-step={nextOf(r) === 'record-payment' ? 'record-payment' : undefined}
                    {...{ [SETTLE_BUTTON_ATTR]: r.id }}
                    aria-label={t('hosted.settle.rowLabel', { client: r.client, amount: formatDecimal(r.outstanding, r.currency, language) })}
                    onClick={(event) => {
                      // MUT-224: the row itself opens the re-date drawer; this button opens only Record payment.
                      event.stopPropagation();
                      onRecordPayment(r.id);
                    }}
                  >
                    {t('hosted.settle.record')}
                  </Button>
                ) : null}
                </>
              ),
            },
          ]
        : []),
    ],
    [t, fixedCustomerId, onRecordPayment, language, external.column, nextOf, remindable, profile],
  );

  const status = filters.status ?? DEFAULT_RECEIVABLE_STATUS;
  const patch = (change: Partial<ReceivableFilters>) => setFilters({ ...filters, ...change });
  const matterOptions = useMemo(() => {
    const scope = fixedCustomerId ?? filters.customerId;
    if (!projects.data || !scope) return projects.data;
    return new Map([...projects.data].filter(([, p]) => p.customerId === scope));
  }, [projects.data, fixedCustomerId, filters.customerId]);

  return (
    <>
      <ReadOnlyNotice profile={profile} />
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
      {remindersOn(features) && !fixedCustomerId && (
        <div className="hp-remind-view">
          <SegmentedTabs<OwedView>
            label={t('hosted.remind.viewSwitch')}
            options={[
              { value: 'documents', label: t('hosted.remind.documentsView') },
              { value: 'customer', label: t('hosted.remind.byCustomer') },
            ]}
            value={view}
            onChange={setView}
          />
        </div>
      )}
      <FilterBar>
        <SegmentedTabs<ReceivableStatusFilter>
          options={[
            { value: 'OPEN', label: t('hosted.status.open.OPEN') },
            { value: 'SETTLED', label: t('hosted.status.open.SETTLED') },
            { value: 'ALL', label: t('hosted.filters.all') },
          ]}
          value={status}
          onChange={(next) => patch({ status: next === DEFAULT_RECEIVABLE_STATUS ? undefined : next })}
        />
        {!fixedCustomerId && <ClientFilter value={filters.customerId} options={customers.data} onChange={(customerId) => patch({ customerId, projectId: undefined })} />}
        <MatterFilter value={filters.projectId} options={matterOptions} onChange={(projectId) => patch({ projectId })} />
        <CurrencyFilter value={filters.currency} onChange={(currency) => patch({ currency })} />
        <DateFilter label={t('hosted.receivables.dueFrom')} value={filters.dueFrom} onChange={(dueFrom) => patch({ dueFrom })} />
        <DateFilter label={t('hosted.receivables.dueTo')} value={filters.dueTo} onChange={(dueTo) => patch({ dueTo })} />
        <ExportListButton
          profile={profile}
          list="income"
          filters={{ customerId: effective.customerId, projectId: effective.projectId, currency: effective.currency, status: status === 'ALL' ? undefined : status, dueAfter: effective.dueFrom, dueBefore: effective.dueTo }}
        />
      </FilterBar>
      <QueryView
        queries={[list, customers, projects]}
        data={rows}
        isEmpty={(r) => r.length === 0}
        empty={
          isNarrowed(filters) ? (
            <NoMatch onClear={() => setFilters({})} />
          ) : (
            <Empty title={t('hosted.receivables.empty.title')} action={addAction} />
          )
        }
      >
        {(r) => (
          <>
            {remindersOn(features) && !fixedCustomerId && view === 'customer' && list.data ? (
              <ReceivablesByCustomer profile={profile} items={list.data} names={new Map([...(customers.data ?? new Map())].map(([id, c]) => [id, c.name]))} canRemind={remindable} />
            ) : (
            <HostedTable
              label={t('hosted.receivables.title')}
              columns={columns}
              rows={r}
              rowKey={(row) => row.id}
              onRowClick={onRedate ? (row) => onRedate(row.id) : undefined}
              canOpen={(row) => row.redatable}
              onRowFileDrop={external.onRowFileDrop}
              canDropFile={external.canDropFile}
            />
            )}
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      {/* MUT-1432: Income's guide row, on the Owed view only while it is the empty page (the customer's own list has none) */}
      {!fixedCustomerId && <EmptyGuide page="income" state={guideState} invoicing={!!setup.data && !elsewhere} />}
      {external.drawer}
    </>
  );
}
