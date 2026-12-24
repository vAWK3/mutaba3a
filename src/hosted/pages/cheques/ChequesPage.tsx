import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type ChequeRow, type HostedProfile } from '../../api/client';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { DateFilter, FilterBar } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { ToConfirmGroup } from '../../components/cheques/ToConfirmGroup';
import { dueStanding } from '../../components/cheques/toClear';
import '../../components/cheques/cheques.css';
import { chequesKey, useToConfirm } from '../../data/chequeQueries';
import { canAddClient, incomeAffordancesFor } from '../../data/incomeAffordances';
import { everyPage } from '../../data/queries';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { useWriteGate } from '../../session/me';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import { ChequeDrawer, chequeStateKey } from './ChequeDrawer';
import { CHEQUE_FILTER_STATES, chequeName, chequeTotals, filterCheques, orderCheques, type ChequeFilterState, type ChequesSearch } from './chequesRules';

const CHUNK = 50;

/**
 * MUT-2549 (epic MUT-2445): the one place for cheques: from customers and to suppliers, every state, with search and
 * filters in the address. A row opens the cheque's record. Emailed cheques are confirmed above the list from customers.
 */
export function ChequesPage({ profile, search, setSearch }: { profile: HostedProfile; search: ChequesSearch; setSearch: (next: ChequesSearch) => void }) {
  const { t, language } = useLanguage();
  const { writable: ungated } = useWriteGate();
  const queryClient = useQueryClient();
  const today = todayInZone(profile.timezone);
  const received = search.list !== 'to';
  const direction = received ? 'RECEIVED' : 'ISSUED';
  // The billing gate and the role's own access: what the server would refuse is not offered.
  const writable = ungated && profile.access.capture === 'read-write';
  const mayAdd = writable && (received ? incomeAffordancesFor(profile, writable).kinds.includes('received') : profile.access.expenses === 'read-write');
  const list = useQuery({
    queryKey: chequesKey(profile.id, 'all', direction),
    queryFn: ({ signal }) => everyPage<ChequeRow>((cursor) => api.cheques(profile.id, { direction, limit: 100, ...(cursor ? { cursor } : {}) }, signal)),
  });
  const waiting = (useToConfirm(profile.id, received && writable).data ?? []).some((i) => i.classifiedAs !== 'CHEQUE_ISSUED');
  const [shown, setShown] = useState(CHUNK);
  const [expenseId, setExpenseId] = useState<string | null>(null);

  useEffect(() => {
    void trackPortal('cheques_to_clear_opened', { direction: received ? 'received' : 'issued', from: 'cheques' });
  }, [received]);

  const rows = useMemo(() => orderCheques(filterCheques(list.data ?? [], search)), [list.data, search]);
  const totals = useMemo(() => chequeTotals(list.data ?? [], today), [list.data, today]);
  const open = search.cheque ? list.data?.find((r) => r.id === search.cheque) : undefined;
  const narrowed = Boolean(search.state || search.q || search.dueFrom || search.dueTo);
  const patch = (change: Partial<ChequesSearch>) => setSearch({ ...search, ...change });
  const closeAdd = () => {
    setExpenseId(null);
    patch({ add: undefined });
    void queryClient.invalidateQueries({ queryKey: chequesKey(profile.id) });
  };

  const addButton = mayAdd ? (
    <Button type="button" variant="primary" size="sm" data-testid="cheque-add" onClick={() => patch({ add: true })}>
      {t('hosted.chequesPage.add')}
    </Button>
  ) : null;

  const columns = useMemo<Column<ChequeRow>[]>(
    () => [
      {
        key: 'who', phone: 'title',
        header: t(received ? 'hosted.cheques.columns.client' : 'hosted.cheques.columns.supplier'),
        cell: (row) => (
          <>
            <span dir="auto">{chequeName(row)}</span>
            <div className="hp-cheque-detail">
              {t('hosted.cheques.cheque')} <bdi dir="ltr">{isolate(row.number)}</bdi>
            </div>
          </>
        ),
      },
      {
        key: 'due', phone: 'detail',
        header: t('hosted.cheques.fields.maturityOn'),
        cell: (row) => (
          <>
            {formatDay(row.maturityOn, language)}
            {row.toClear && dueStanding(row, today) !== 'later' && (
              <div>
                <Badge variant="warning" size="sm">
                  {t(dueStanding(row, today) === 'today' ? 'hosted.cheques.dueToday' : 'hosted.cheques.pastDue')}
                </Badge>
              </div>
            )}
          </>
        ),
      },
      { key: 'state', phone: 'detail', header: t('hosted.cheques.columns.state'), cell: (row) => <Badge variant="neutral" size="sm">{t(chequeStateKey(row))}</Badge> },
      { key: 'amount', phone: 'amount', header: t('hosted.cheques.fields.amount'), numeric: true, cell: (row) => <DecimalAmount value={row.amount} currency={row.currency} /> },
    ],
    [t, language, received, today],
  );

  const money = (totalsOf: { amount: string; currency: ChequeRow['currency'] }[]) => totalsOf.map((m) => isolateAmount(formatDecimal(m.amount, m.currency, language))).join(' · ');
  const states: readonly ChequeFilterState[] = received ? CHEQUE_FILTER_STATES : CHEQUE_FILTER_STATES.filter((s) => s !== 'deposited');

  return (
    <>
      <PageHeader title={t('hosted.chequesPage.title')}>
        <div className="hp-search">
          <SearchInput value={search.q ?? ''} onChange={(q) => patch({ q: q || undefined })} placeholder={t('hosted.chequesPage.search')} />
        </div>
        {addButton}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <SegmentedTabs<'from' | 'to'>
        className="hp-tabs"
        label={t('hosted.chequesPage.title')}
        options={[
          { value: 'from', label: t('hosted.chequesPage.fromCustomers') },
          { value: 'to', label: t('hosted.chequesPage.toSuppliers') },
        ]}
        value={received ? 'from' : 'to'}
        onChange={(next) => setSearch(next === 'to' ? { list: 'to' } : {})}
      />
      <FilterBar>
        <SegmentedTabs<'all' | ChequeFilterState>
          label={t('hosted.cheques.columns.state')}
          options={[{ value: 'all', label: t('hosted.filters.all') }, ...states.map((s) => ({ value: s, label: t(`hosted.chequesPage.state.${s}`) }))]}
          value={search.state ?? 'all'}
          onChange={(next) => patch({ state: next === 'all' ? undefined : next })}
        />
        <DateFilter label={t('hosted.bills.dueFrom')} value={search.dueFrom} onChange={(dueFrom) => patch({ dueFrom })} />
        <DateFilter label={t('hosted.bills.dueTo')} value={search.dueTo} onChange={(dueTo) => patch({ dueTo })} />
      </FilterBar>
      {(totals.inHand.length > 0 || totals.dueThisWeek.length > 0) && (
        <p className="hp-cheque-sum" data-testid="cheque-totals">
          {received && totals.inHand.length > 0 && (
            <span>
              {money(totals.inHand)} {t('hosted.chequesPage.inHandTotal')}
            </span>
          )}
          {received && totals.inHand.length > 0 && totals.dueThisWeek.length > 0 && ' · '}
          {totals.dueThisWeek.length > 0 && (
            <span>
              {money(totals.dueThisWeek)} {t('hosted.chequesPage.dueThisWeek')}
            </span>
          )}
        </p>
      )}
      {received && writable && <ToConfirmGroup profile={profile} writable={writable} />}
      <QueryView
        queries={[list]}
        data={list.data}
        isEmpty={(all) => all.length === 0}
        empty={waiting ? null : <Empty title={t('hosted.chequesPage.empty')} action={addButton} />}
      >
        {() =>
          rows.length === 0 && narrowed ? (
            <NoMatch onClear={() => setSearch(received ? {} : { list: 'to' })} />
          ) : (
            <>
              <HostedTable label={t('hosted.chequesPage.title')} columns={columns} rows={rows.slice(0, shown)} rowKey={(row) => row.id} onRowClick={(row) => patch({ cheque: row.id })} />
              <ShowMore hasMore={rows.length > shown} loading={false} onMore={() => setShown((n) => n + CHUNK)} />
            </>
          )
        }
      </QueryView>
      {open && <ChequeDrawer key={open.id} profile={profile} row={open} today={today} writable={writable} onClose={() => patch({ cheque: undefined })} onFailed={() => void list.refetch()} />}
      {search.add && mayAdd && received && <IncomeDrawerHost profile={profile} drawer={{ newIncome: 'received', by: 'cheque' }} onClose={closeAdd} onOpen={() => closeAdd()} />}
      {search.add && mayAdd && !received && (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode={expenseId ? 'edit' : 'create'}
          {...(expenseId ? { expenseId } : {})}
          onClose={closeAdd}
          onDeleted={closeAdd}
          onCreated={setExpenseId}
          canAddClient={canAddClient(profile, writable)}
          firm={profile.business}
          startPaidBy="cheque"
          submitter={profile.role === 'SUBMITTER'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
        />
      )}
    </>
  );
}
