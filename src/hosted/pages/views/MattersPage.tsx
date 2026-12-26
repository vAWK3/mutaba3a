import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { Currency, Matter } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { HostedTable, type Column } from '../../components/HostedTable';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { MatterFormDrawer } from '../../components/MatterDrawerForm';
import { MoreActionsMenu, type MoreAction } from '../../components/MoreActionsMenu';
import { PageExpenseDrawer } from '../../components/PageExpenseDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useProjectActions } from '../../components/useProjectActions';
import type { ExpenseDrawerSearch, IncomeDrawerSearch } from '../../data/filters';
import { collectedPercent, filterMatters, type MattersFilter } from '../../data/matters';
import { useProjectEntries } from '../../data/projectEntries';
import { useMatters } from '../../data/projectQueries';
import { isSubmitter } from '../../data/roleAccess';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from './shared';

/**
 * MUT-2612 (ADR-793, ux.md A "own place"): Malafat's matters, apart from projects. Each shows its fee, what was
 * collected, what is left and its expenses, per currency. A matter opens beside the list; its name, customer and fee are
 * Malafat's, and money is recorded on it here.
 */
export interface MattersSearch extends ExpenseDrawerSearch, IncomeDrawerSearch {
  matter?: string;
  filter?: 'to-collect' | 'waiting';
  show?: 'income' | 'expenses';
  newMatter?: true;
}

type Row = Matter['byCurrency'][number];

/** One figure across a matter's currencies, one line each, never summed; a dash where there is none. */
function Figures({ matter, of }: { matter: Matter; of: (row: Row) => { amount: string; monthly?: boolean } | null }) {
  const { t } = useLanguage();
  if (matter.byCurrency.length === 0) return <>—</>;
  return (
    <>
      {matter.byCurrency.map((row) => {
        const value = of(row);
        return (
          <div key={row.currency}>
            {value ? (
              <>
                <DecimalAmount value={value.amount} currency={row.currency as Currency} />
                {value.monthly && <span className="hp-muted"> {t('hosted.mattersPage.monthly')}</span>}
              </>
            ) : (
              '—'
            )}
          </div>
        );
      })}
    </>
  );
}

export function MattersPage({ search, setSearch }: { search: MattersSearch; setSearch: (next: MattersSearch) => void }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const { writable } = useWriteGate();
  const list = useMatters(profile.id);
  const [renaming, setRenaming] = useState(false);
  const filter: MattersFilter = search.filter ?? 'all';

  useEffect(() => {
    // The address keeps the chip as `to-collect`; the contract's values are snake_case (MUT-2658).
    void trackPortal('matters_opened', { filter: filter === 'to-collect' ? 'to_collect' : filter });
  }, [filter]);

  const data = list.data;
  const canCreate = writable && Boolean(profile.matters?.canCreate);
  const disconnected = data?.state === 'DISCONNECTED';
  const rows = useMemo(() => (data ? filterMatters(data.items, filter) : []), [data, filter]);
  const open = data?.items.find((m) => m.id === search.matter);

  const columns = useMemo<Column<Matter>[]>(
    () => [
      {
        key: 'matter',
        phone: 'title',
        header: t('hosted.mattersPage.columns.matter'),
        cell: (m) => (
          <>
            <span dir="auto">{m.name}</span>
            {!m.inMalafat && <div className="hp-muted">{t(disconnected ? 'hosted.mattersPage.notInMalafat' : 'hosted.mattersPage.notYet')}</div>}
          </>
        ),
      },
      { key: 'customer', phone: 'detail', header: t('hosted.mattersPage.columns.customer'), cell: (m) => <span dir="auto">{m.customerName}</span> },
      { key: 'fee', phone: 'detail', header: t('hosted.mattersPage.columns.fee'), numeric: true, cell: (m) => <Figures matter={m} of={(r) => r.fee} /> },
      { key: 'collected', header: t('hosted.mattersPage.columns.collected'), numeric: true, cell: (m) => <Figures matter={m} of={(r) => ({ amount: r.collected })} /> },
      { key: 'toCollect', phone: 'amount', header: t('hosted.mattersPage.columns.toCollect'), numeric: true, cell: (m) => <Figures matter={m} of={(r) => (r.toCollect === null ? null : { amount: r.toCollect })} /> },
      { key: 'expenses', header: t('hosted.mattersPage.columns.expenses'), numeric: true, cell: (m) => <Figures matter={m} of={(r) => ({ amount: r.expenses })} /> },
    ],
    [t, disconnected],
  );

  const newButton = canCreate ? (
    <Button variant="primary" size="sm" data-testid="matter-new" onClick={() => setSearch({ ...search, newMatter: true })}>
      {t('hosted.mattersPage.new')}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title={t('hosted.mattersPage.title')}>{newButton}</PageHeader>
      {disconnected && data?.disconnectedOn && (
        <div className="hp-banner hp-banner-info" role="status">
          {t('hosted.mattersPage.disconnected', { date: formatDay(data.disconnectedOn, language) })}
        </div>
      )}
      <SegmentedTabs<MattersFilter>
        label={t('hosted.mattersPage.title')}
        options={[
          { value: 'all', label: t('hosted.filters.all') },
          { value: 'to-collect', label: t('hosted.mattersPage.columns.toCollect') },
          { value: 'waiting', label: t(disconnected ? 'hosted.mattersPage.notInMalafat' : 'hosted.mattersPage.notYet') },
        ]}
        value={filter}
        onChange={(next) => setSearch({ ...search, filter: next === 'all' ? undefined : next })}
      />
      <QueryView queries={[list]} data={data} loading={<Skeleton rows={4} />} isEmpty={(d) => d.items.length === 0} empty={<Empty title={t('hosted.mattersPage.empty')} action={newButton} />}>
        {() => <HostedTable label={t('hosted.mattersPage.title')} columns={columns} rows={rows} rowKey={(m) => m.id} linkColumn="matter" onRowClick={(m) => setSearch({ ...search, matter: m.id })} />}
      </QueryView>
      {open && <MatterPane matter={open} disconnected={disconnected} search={search} setSearch={setSearch} onRename={() => setRenaming(true)} onChanged={() => void list.refetch()} />}
      {search.newMatter && canCreate && <MatterFormDrawer profileId={profile.id} onClose={() => setSearch({ ...search, newMatter: undefined })} onSaved={(m) => setSearch({ filter: search.filter, matter: m.id })} />}
      {renaming && open && <MatterFormDrawer profileId={profile.id} matter={open} onClose={() => setRenaming(false)} onSaved={() => setRenaming(false)} />}
    </>
  );
}

function MatterPane({ matter, disconnected, search, setSearch, onRename, onChanged }: { matter: Matter; disconnected: boolean; search: MattersSearch; setSearch: (next: MattersSearch) => void; onRename: () => void; onChanged: () => void }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const { writable } = useWriteGate();
  const entries = useProjectEntries(profile.id, matter.id);
  const actions = useProjectActions(profile.id);
  const show = search.show ?? 'all';
  const mayWrite = writable && !disconnected && !isSubmitter(profile);
  const { expense, newExpense, income, payment, settle, writeOff, newIncome, forProject, ...page } = search;
  const drawer: IncomeDrawerSearch = { income, payment, settle, writeOff, newIncome, forProject };
  // One drawer at a time: an entry's own drawer replaces the matter's.
  const entryOpen = Boolean(expense || newExpense || newIncome || income || payment || settle || writeOff);
  const closeEntry = () => {
    setSearch(page);
    onChanged();
  };

  const menu: MoreAction[] = [];
  if (writable && !matter.inMalafat && !isSubmitter(profile)) {
    menu.push({ label: t('hosted.mattersPage.rename'), onSelect: onRename });
    if (entries.data && entries.data.entries.length === 0) menu.push({ label: t('hosted.projects.delete'), tone: 'danger', onSelect: () => void actions.remove(matter, () => setSearch({ filter: search.filter })) });
  }

  if (entryOpen) {
    return (
      <>
        {(expense || (newExpense && mayWrite)) && <PageExpenseDrawer profile={profile} expenseId={expense} initialProjectId={forProject} onCreated={(id) => setSearch({ ...page, expense: id })} onClose={closeEntry} />}
        <IncomeDrawerHost profile={profile} drawer={drawer} defaultCustomerId={newIncome ? (matter.customerId ?? undefined) : undefined} onClose={closeEntry} onOpen={(next) => setSearch({ ...page, ...next })} />
      </>
    );
  }

  const visible = (entries.data?.entries ?? []).filter((e) => show === 'all' || (show === 'income' ? e.direction === 'in' : e.direction === 'out'));
  return (
    <Drawer title={matter.name} onClose={() => setSearch({ filter: search.filter })} closeLabel={t('common.close')}>
      <div data-testid="matter-pane">
        <p>
          {matter.customerId && (
            <Link className="hp-link" to={`/p/${profile.id}/clients/${matter.customerId}`}>
              {matter.customerName}
            </Link>
          )}
          {!matter.inMalafat && <span className="hp-muted"> · {t(disconnected ? 'hosted.mattersPage.notInMalafat' : 'hosted.mattersPage.notYet')}</span>}
        </p>
        {matter.byCurrency.map((row) => (
          <div className="hp-strip" role="group" aria-label={row.currency} key={row.currency}>
            {(['fee', 'collected', 'toCollect', 'expenses'] as const).map((name) => {
              const amount = name === 'fee' ? (row.fee?.amount ?? null) : row[name];
              return (
                <div className="hp-stat" key={name}>
                  <span className="hp-stat-label">{t(`hosted.mattersPage.columns.${name}`)}</span>
                  <span className="hp-stat-value">
                    {amount === null ? '—' : <DecimalAmount value={amount} currency={row.currency as Currency} />}
                    {name === 'fee' && row.fee?.monthly && <span className="hp-muted"> {t('hosted.mattersPage.monthly')}</span>}
                  </span>
                </div>
              );
            })}
            {row.fee && !row.fee.monthly && <progress className="hp-issued-request-bar" max={100} value={collectedPercent(row.collected, row.fee.amount)} aria-label={t('hosted.mattersPage.columns.collected')} />}
          </div>
        ))}
        <div className="hp-project-actions">
          {mayWrite && (
            <>
              <Button variant="primary" size="sm" onClick={() => setSearch({ ...page, newExpense: true, forProject: matter.id })}>
                {t('hosted.mattersPage.addExpense')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setSearch({ ...page, newIncome: 'received', forProject: matter.id })}>
                {t('hosted.projects.recordIncome')}
              </Button>
            </>
          )}
          {matter.url && (
            <a className="btn btn-secondary btn-sm" href={matter.url} target="_blank" rel="noreferrer">
              {t('hosted.mattersPage.open')}
            </a>
          )}
          {menu.length > 0 && <MoreActionsMenu label={t('hosted.projects.moreActions')} buttonClassName="btn btn-secondary btn-sm" panelClassName="hp-group-menu" actions={menu} />}
        </div>
        <SegmentedTabs<'all' | 'income' | 'expenses'>
          label={t('hosted.projects.entries')}
          options={[
            { value: 'all', label: t('hosted.projects.all') },
            { value: 'income', label: t('hosted.projects.income') },
            { value: 'expenses', label: t('hosted.projects.expenses') },
          ]}
          value={show}
          onChange={(next) => setSearch({ ...search, show: next === 'all' ? undefined : next })}
        />
        <QueryView queries={[entries]} data={entries.data ? visible : undefined} loading={<Skeleton rows={3} />} isEmpty={(r) => r.length === 0} empty={<p className="hp-muted">{t('hosted.projects.noEntries')}</p>}>
          {(items) => (
            <ul className="hp-matter-entries" aria-label={t('hosted.projects.entries')}>
              {items.map((entry) => (
                <li key={entry.key}>
                  <span>
                    <span dir="auto">{entry.title || t(`hosted.projects.kind.${entry.kind}`)}</span>
                    {entry.date && <span className="hp-muted"> · {formatDay(entry.date, language)}</span>}
                  </span>
                  <DecimalAmount value={entry.direction === 'out' ? `-${entry.amount}` : entry.amount} currency={entry.currency} />
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </div>
    </Drawer>
  );
}
