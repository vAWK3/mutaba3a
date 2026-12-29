import { useMemo, useState } from 'react';
import { Navigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { Skeleton } from '../../components/QueryView';
import type { IncomeDrawerSearch } from '../../data/filters';
import { useRefetchLedger } from '../../data/ledgerQueries';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { useMe } from '../../session/me';
import { LEDGER_FEATURE } from '../../data/ledgerFeature';
import { PeriodFilter } from '../client-books/PeriodFilter';
import { firstDay, lastDay, monthOfDate, periodLabel, periodOf, periodSearch, type ClientBookSearch, type Period } from '../client-books/clientBooksRules';
import { LedgerSide, LedgerView } from './LedgerView';
import type { LedgerSource } from './ledgerContext';
import { ledgerPeriod, sourceOpener } from './ledgerPeriod';
import { useCanWriteEntries } from './useCanWriteEntries';
import { useLedgerNav } from './useLedgerNav';
import { offers } from '../../data/jurisdiction';

type LedgerPageSearch = Pick<ClientBookSearch, 'preset' | 'from' | 'to'>;

/** `/p/$profileId/ledger`: the firm's own Bookkeeper, on the same books an accountant reads from the client's book. */
export function LedgerPage({ profile, search, setSearch }: { profile: HostedProfile; search: LedgerPageSearch; setSearch: (next: LedgerPageSearch) => void }) {
  const mayRead = useMe().user.features.includes(LEDGER_FEATURE) && profile.role === 'BOOKKEEPER';
  if (!mayRead) return <Navigate to={`/p/${profile.id}` as never} replace />;
  return <BookkeeperLedger profile={profile} search={search} setSearch={setSearch} />;
}

function BookkeeperLedger({ profile, search, setSearch }: { profile: HostedProfile; search: LedgerPageSearch; setSearch: (next: LedgerPageSearch) => void }) {
  const { t, language } = useLanguage();
  const nav = useLedgerNav();
  const [current] = useState(() => monthOfDate(new Date()));
  const door = useMemo(() => ({ kind: 'profile' as const, profileId: profile.id }), [profile.id]);
  const refetch = useRefetchLedger(door);
  const vat = useCurrentVatPeriod(profile.id, offers(profile, 'VAT_PERIODS'));
  const chosen = Boolean(search.preset || search.from || search.to);
  const period = chosen ? periodOf(search, current) : ledgerPeriod(vat.data ? { from: vat.data.startDate.slice(0, 7), to: vat.data.endDate.slice(0, 7) } : null, current);
  const days = { from: firstDay(period.from), to: lastDay(period.to), label: periodLabel(period.from, period.to, language) };
  const [expense, setExpense] = useState<string | null>(null);
  const [income, setIncome] = useState<IncomeDrawerSearch | null>(null);
  const canWrite = useCanWriteEntries(door, true, true);
  const back = () => {
    setExpense(null);
    setIncome(null);
    void refetch();
  };
  const openSource = ({ type, id }: LedgerSource) => sourceOpener(type, id, setExpense, setIncome);
  return (
    <>
      <header className="hp-page-header">
        <h1>{t('hosted.ledgerBooks.tab')}</h1>
        {canWrite && (
          <Button size="sm" onClick={() => nav.setSearch({ newEntry: true }, 'push')} data-testid="ledger-new-entry">
            {t('hosted.ledgerBooks.newEntry')}
          </Button>
        )}
      </header>
      <div className="hp-client-book-body">
        <aside className="hp-client-book-side" aria-label={t('hosted.clientBooks.filters.label')}>
          <PeriodFilter period={period} current={current} onChange={(next: Period) => setSearch(periodSearch(next))} />
          <LedgerSide door={door} period={days} />
        </aside>
        <section className="hp-client-book-main">
          {!chosen && vat.isLoading ? (
            <Skeleton rows={8} />
          ) : (
            <LedgerView door={door} period={days} writes openSource={openSource} covered={expense !== null || income !== null} path={`/p/${profile.id}/ledger`} keep={chosen ? (periodSearch(period) as Record<string, string>) : {}} />
          )}
        </section>
      </div>
      {expense && <ExpenseDrawer profileId={profile.id} mode="edit" expenseId={expense} onClose={back} onDeleted={back} firm />}
      {income && <IncomeDrawerHost profile={profile} drawer={income} onClose={back} onOpen={setIncome} />}
    </>
  );
}
