import { useEffect, useMemo } from 'react';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { StatementListItem } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { FilterBar } from '../../components/FilterControls';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useStatementList, useStatementsAvailability } from '../../data/bankStatementQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { minorStringToDecimal } from '../../format/minor';
import { useProfile, useWriteGate } from '../../session/me';
import { monthName } from '../budget/budgetFormat';
import { NoMatch, PageHeader } from '../views/shared';
import { StatementDrop } from './StatementDrop';
import { StatementsArchive } from './StatementsArchive';
import { canWriteStatements } from './rules';
import { accountKey, filterStatements, monthOf, totalToMatch, type StatementKindFilter, type StatementsSearch, type StatementsTab } from './statementsPlace';
import './statements.css';

const SKELETON_ROWS = 3;

/**
 * MUT-2550 (epic MUT-2445): the Statements place. Bank and card statements, split and filtered by account and month,
 * each with how many of its rows still have no record.
 */
export function StatementsPlacePage({ search, setSearch }: { search: StatementsSearch; setSearch: (next: StatementsSearch) => void }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useStatementsAvailability(profile.id);
  // Watched from here: a second watcher mounting under a failed list would ask again and never settle.
  const list = useStatementList(profile.id);
  const { writable: gateOpen } = useWriteGate();
  const writable = canWriteStatements(profile, gateOpen);
  const patch = (change: Partial<StatementsSearch>) => setSearch({ ...search, ...change });
  const addButton =
    writable && availability === 'on' ? (
      <Button type="button" variant="primary" size="sm" data-testid="statement-add" onClick={() => patch({ add: true })}>
        {t('hosted.statementsPlace.add')}
      </Button>
    ) : null;

  return (
    <>
      <PageHeader help="statements" title={t('hosted.statements.title')}>
        <div className="hp-search">
          <SearchInput value={search.q ?? ''} onChange={(q) => patch({ q: q || undefined })} placeholder={t('hosted.statementsPlace.search')} />
        </div>
        {addButton}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      {availability === 'checking' && <Skeleton rows={SKELETON_ROWS} />}
      {availability === 'off' && <Empty title={t('hosted.receipts.unavailable.title')} />}
      {availability === 'on' && <Statements list={list} search={search} setSearch={setSearch} writable={writable} addButton={addButton} />}
      {search.add && writable && availability === 'on' && (
        <Drawer title={t('hosted.statementsPlace.add')} onClose={() => patch({ add: undefined })} closeLabel={t('common.close')}>
          <StatementDrop profileId={profile.id} writable={writable} />
        </Drawer>
      )}
    </>
  );
}

function Statements({ list, search, setSearch, writable, addButton }: { list: ReturnType<typeof useStatementList>; search: StatementsSearch; setSearch: (next: StatementsSearch) => void; writable: boolean; addButton: React.ReactNode }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const tp = useTp();
  const patch = (change: Partial<StatementsSearch>) => setSearch({ ...search, ...change });

  const tab = search.tab ?? 'all';
  useEffect(() => {
    void trackPortal('statements_list_opened', { filter: tab === 'to-match' ? 'to_match' : tab });
  }, [tab]);

  const accountName = useMemo(
    () => (item: StatementListItem) => (item.accountTail && item.kind ? t(item.kind === 'card' ? 'hosted.statements.kindCard' : 'hosted.statements.kindBank', { last4: item.accountTail }) : t('hosted.statements.untitled')),
    [t],
  );
  const options = useMemo(() => {
    const accounts = new Map<string, string>();
    const months = new Set<string>();
    for (const item of list.data ?? []) {
      const key = accountKey(item);
      if (key && (!search.kind || item.kind === search.kind)) accounts.set(key, accountName(item));
      months.add(monthOf(item));
    }
    return { accounts: [...accounts], months: [...months].sort().reverse() };
  }, [list.data, search.kind, accountName]);
  const rows = useMemo(
    () =>
      filterStatements(list.data ?? [], search, (item) =>
        [
          accountName(item),
          monthName(monthOf(item), language),
          item.total !== null && item.currency ? formatDecimal(minorStringToDecimal(item.total, item.currency, item.total.startsWith('-')), item.currency, language) : '',
        ].join(' '),
      ),
    [list.data, search, accountName, language],
  );
  const waiting = totalToMatch(list.data ?? []);

  return (
    <>
      <SegmentedTabs<'all' | StatementsTab>
        className="hp-tabs"
        label={t('hosted.statements.title')}
        options={[
          { value: 'all', label: t('hosted.filters.all') },
          { value: 'to-match', label: t('hosted.statementsPlace.toMatch') },
          { value: 'matched', label: t('hosted.statementsPlace.matched') },
        ]}
        value={tab}
        onChange={(next) => patch({ tab: next === 'all' ? undefined : next })}
      />
      <FilterBar>
        <Select
          aria-label={t('hosted.statementsPlace.bankOrCard')}
          value={search.kind ?? ''}
          onChange={(e) => patch({ kind: (e.target.value || undefined) as StatementKindFilter | undefined, account: undefined })}
        >
          <option value="">{t('hosted.statementsPlace.bankOrCard')}</option>
          <option value="bank">{t('hosted.statementsPlace.bank')}</option>
          <option value="card">{t('hosted.statementsPlace.card')}</option>
        </Select>
        <Select aria-label={t('hosted.statements.account')} value={search.account ?? ''} onChange={(e) => patch({ account: e.target.value || undefined })}>
          <option value="">{t('hosted.statements.account')}</option>
          {options.accounts.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Select>
        <Select aria-label={t('hosted.statementsPlace.month')} value={search.month ?? ''} onChange={(e) => patch({ month: e.target.value || undefined })}>
          <option value="">{t('hosted.statementsPlace.month')}</option>
          {options.months.map((month) => (
            <option key={month} value={month}>
              {monthName(month, language)}
            </option>
          ))}
        </Select>
      </FilterBar>
      {waiting > 0 && (
        <p className="hp-stmt-sum" data-testid="statements-to-match">
          {tp('hosted.statementsPlace.rowsToMatch', waiting)}
        </p>
      )}
      <QueryView queries={[list]} data={list.data} loading={<Skeleton rows={SKELETON_ROWS} />} isEmpty={(all) => all.length === 0} empty={<Empty title={t('hosted.statementsPlace.empty')} action={addButton} />}>
        {() => (rows.length === 0 ? <NoMatch onClear={() => setSearch({})} /> : <StatementsArchive profileId={profile.id} items={rows} writable={writable} place />)}
      </QueryView>
    </>
  );
}
