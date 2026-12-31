import { useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useIncomeViewOpened } from '../../analytics/incomeViewOpened';
import { ADD_BUTTON_ATTR, IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { HostedTable, type Column } from '../../components/HostedTable';
import { MoneyInDrawer } from '../../components/moneyIn/MoneyInDrawer';
import { MoneyQuestions } from '../../components/moneyIn/Questions';
import { RegularItemDrawer } from '../../components/moneyIn/RegularItemDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import '../../components/moneyIn/moneyIn.css';
import { splitIncomeDrawer, type IncomePageSearch } from '../../data/filters';
import { canOpenPayment, incomeAffordancesFor } from '../../data/incomeAffordances';
import { monthOfToday, useOwnWithdrawals, useReceivedFeed, useRegularAnswers, useRegularItems } from '../../data/moneyInQueries';
import { MONEY_KINDS, moneyKindKey, payDateIn, type MoneyKind, type RegularItem } from '../../data/moneyIn';
import type { Payment } from '../../api/client';
import { useCustomerDirectory } from '../../data/queries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, formatDayMonth } from '../../format/dates';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { ReviewLine } from '../review/ReviewLine';
import { PageHeader, ShowMore } from '../views/shared';
import { MoneyInTabs } from './MoneyInTabs';
import { moneyRows, rowsOfKind, type KindFilter, type MoneyRow, type ReceivedEntry } from './moneyInRows';

/**
 * MUT-2622 (ADR-795): You's `/owed` as Money in: what is still asked about, then what came in with its kind, then this
 * month's regular amounts. Businesses keep Income.
 */
export function MoneyInPage({ search, setSearch }: { search: IncomePageSearch; setSearch: (next: IncomePageSearch) => void }) {
  const profile = useProfile();
  const userId = useMe().user.id;
  const features = useMe().user.features;
  const { writable } = useWriteGate();
  const { t, language } = useLanguage();
  const { drawer } = splitIncomeDrawer(search);
  const payments = useReceivedFeed(profile.id);
  const withdrawals = useOwnWithdrawals(profile.id, features.includes('own_withdrawals'));
  const regular = useRegularItems(profile.id, true);
  const customers = useCustomerDirectory(profile.id);
  const [filter, setFilter] = useState<KindFilter>('all');
  const [adding, setAdding] = useState<MoneyKind | null>(null);
  useIncomeViewOpened('received');

  const rows = useMemo(
    () => (payments.data && customers.data ? moneyRows(payments.data, withdrawals.data?.items ?? [], (id) => customers.data.get(id)?.name, Boolean(payments.hasNextPage)) : undefined),
    [payments.data, payments.hasNextPage, withdrawals.data, customers.data],
  );
  const openable = useMemo(() => new Set((payments.data ?? []).filter((e) => canOpenPayment(profile, asPayment(e), userId, writable)).map((e) => e.income.id)), [payments.data, profile, userId, writable]);
  const items = (regular.data?.items ?? []).filter((i) => i.moneyKind);

  const close = () => setSearch(search.view ? { view: search.view } : {});
  const open = (paymentId: string) => setSearch({ ...(search.view ? { view: search.view } : {}), payment: paymentId });
  const canAdd = incomeAffordancesFor(profile, writable).kinds.includes('received');
  const add = () => setSearch({ ...(search.view ? { view: search.view } : {}), newIncome: 'received' });

  const columns: Column<MoneyRow>[] = [
    { key: 'date', phone: 'detail', header: t('hosted.moneyIn.date'), cell: (r) => formatDay(r.date, language) },
    {
      key: 'kind',
      phone: 'title',
      header: t('hosted.moneyIn.kind'),
      cell: (r) => {
        if (r.source === 'withdrawal') return t('hosted.moneyIn.payYourself');
        if (r.kind) return t(moneyKindKey(r.kind));
        if (!openable.has(r.id)) return t('hosted.moneyIn.noKind');
        return (
          <button
            type="button"
            className="hp-link-button hp-mi-add-kind press"
            onClick={(e) => {
              e.stopPropagation();
              open(r.id);
            }}
          >
            {t('hosted.moneyIn.addKind')}
          </button>
        );
      },
    },
    {
      key: 'from',
      phone: 'detail',
      header: t('hosted.moneyIn.from'),
      cell: (r) => (
        <span className="hp-mi-tags">
          {r.from && <bdi dir="auto">{r.from}</bdi>}
          {r.onStatement && <span className="hp-mi-sub">{t('hosted.moneyIn.inStatement')}</span>}
        </span>
      ),
    },
    { key: 'amount', phone: 'amount', header: t('hosted.moneyIn.amount'), numeric: true, cell: (r) => <DecimalAmount value={r.amount} currency={r.currency} /> },
  ];

  const kinds = MONEY_KINDS.filter((kind) => rows?.some((r) => r.kind === kind));
  const chips: KindFilter[] = ['all', ...(rows?.some((r) => r.kind === null) ? (['none'] as const) : []), ...kinds];
  // A chip whose last row changed its kind goes, and the list goes back to all.
  const active: KindFilter = chips.includes(filter) ? filter : 'all';

  return (
    <>
      <PageHeader help="income" title={t('hosted.moneyIn.title')}>
        {canAdd && (
          <span className="hp-page-header-actions">
            <Button variant="primary" size="sm" onClick={add} {...{ [ADD_BUTTON_ATTR]: '' }}>
              {t('hosted.moneyIn.add')}
            </Button>
          </span>
        )}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <MoneyInTabs active="in" />
      <ReviewLine profileId={profile.id} />
      <MoneyQuestions profile={profile} />
      <QueryView
        queries={[payments, customers, regular]}
        data={rows && regular.data ? rows : undefined}
        loading={<Skeleton rows={4} />}
        isEmpty={(r) => r.length === 0 && items.length === 0 && !payments.hasNextPage}
        empty={
          <Empty
            title={t('hosted.moneyIn.empty')}
            action={
              canAdd ? (
                <Button variant="primary" size="sm" onClick={() => setAdding('SALARY')}>
                  {t('hosted.moneyIn.addSalary')}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {(all) =>
          all.length === 0 && !payments.hasNextPage ? null : (
            <>
              <div className="hp-mi-chips hp-mi-filters" role="group" aria-label={t('hosted.moneyIn.kind')}>
                {chips.map((chip) => (
                  <button key={chip} type="button" className="hp-doc-chip press" aria-pressed={active === chip} onClick={() => setFilter(chip)}>
                    {chip === 'all' ? t('hosted.filters.all') : chip === 'none' ? t('hosted.moneyIn.noKind') : t(moneyKindKey(chip))}
                  </button>
                ))}
              </div>
              <HostedTable
                label={t('hosted.moneyIn.title')}
                columns={columns}
                rows={rowsOfKind(all, active)}
                rowKey={(r) => r.id}
                linkColumn="date"
                canOpen={(r) => openable.has(r.id)}
                onRowClick={(r) => open(r.id)}
              />
              <ShowMore hasMore={payments.hasNextPage} loading={payments.isFetchingNextPage} onMore={() => void payments.fetchNextPage()} />
            </>
          )
        }
      </QueryView>
      {items.length > 0 && <ThisMonth items={items} asked={regular.data?.questions ?? []} />}
      {adding && <MoneyInDrawer profile={profile} initialKind={adding} onClose={() => setAdding(null)} />}
      <IncomeDrawerHost profile={profile} drawer={drawer} onClose={close} onOpen={(next) => setSearch({ ...(search.view ? { view: search.view } : {}), ...next })} />
    </>
  );
}

/** `canOpenPayment` reads these four of a payment, and a feed entry has them all. */
const asPayment = ({ origin, createdByUserId, income }: ReceivedEntry) =>
  ({
    origin,
    capturedBy: createdByUserId ? { userId: createdByUserId } : null,
    status: income.status === 'reversed' ? ('REVERSED' as const) : ('POSTED' as const),
    reversalReason: income.reversalReason ?? null,
  }) as Payment;

/** This month's regular amounts, each with what was answered and its Undo; the one still asked is above the list. */
function ThisMonth({ items, asked }: { items: readonly RegularItem[]; asked: readonly { itemId: string; month: string }[] }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const { writable } = useWriteGate();
  const answers = useRegularAnswers(profile.id);
  const month = monthOfToday(profile);
  const [edit, setEdit] = useState<RegularItem | null>(null);
  const shown = items.filter((i) => !asked.some((q) => q.itemId === i.id && q.month === month));
  if (shown.length === 0) return null;
  return (
    <section className="hp-mi-month" aria-labelledby="hp-mi-month">
      <h2 id="hp-mi-month" className="hp-home-section-title">
        {t('common.dateField.thisMonth')}
      </h2>
      <ul>
        {shown.map((item) => (
          <li key={item.id}>
            <button type="button" className="hp-mi-item press" disabled={!writable} onClick={() => setEdit(item)}>
              <strong>{item.name ? <bdi dir="auto">{item.name}</bdi> : t(moneyKindKey(item.moneyKind))}</strong>
              <span className="hp-mi-sub">
                {t(moneyKindKey(item.moneyKind))}
                {item.payDay ? ` · ${formatDayMonth(payDateIn(item.payDay, month), language)}` : ''}
              </span>
            </button>
            <span className="hp-mi-sub">{t(item.answer ? (item.answer.state === 'RECEIVED' ? 'hosted.moneyIn.received' : 'hosted.moneyIn.notReceived') : 'hosted.moneyIn.expected')}</span>
            {item.answer && writable && (
              <Button variant="secondary" size="sm" disabled={answers.busy} onClick={() => void answers.undo(item.id, month, item.moneyKind)}>
                {t('hosted.moneyPages.undo')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {edit && <RegularItemDrawer profile={profile} item={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}
