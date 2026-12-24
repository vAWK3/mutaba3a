import { useEffect, useMemo } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { HostedProfile, SupplierOverviewItem } from '../../api/client';
import { CategoryFilter, FilterBar } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useExpenseCategories } from '../../data/expenseQueries';
import { useSupplierOverview } from '../../data/supplierQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { useWriteGate } from '../../session/me';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import { AddSupplierDrawer } from './AddSupplierDrawer';
import type { SuppliersSearch } from './suppliersRules';

const money = (lines: SupplierOverviewItem['toPay']) =>
  lines.length ? (
    lines.map((m) => (
      <div key={m.currency}>
        <DecimalAmount value={m.amount} currency={m.currency} />
      </div>
    ))
  ) : (
    <>—</>
  );

/**
 * MUT-2551 (epic MUT-2445): every supplier with what is to pay and what was spent this year, most spent first (the
 * server's order). Search and filters are in the address; a row opens the supplier's page.
 */
export function SuppliersPage({ profile, search, setSearch }: { profile: HostedProfile; search: SuppliersSearch; setSearch: (next: SuppliersSearch) => void }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { writable: ungated } = useWriteGate();
  const writable = ungated && profile.access.expenses === 'read-write';
  const list = useSupplierOverview(profile.id, search);
  const categories = useExpenseCategories(profile.id);
  const patch = (change: Partial<SuppliersSearch>) => setSearch({ ...search, ...change });
  const open = (vendorId: string) => void navigate({ to: `/p/${profile.id}/vendors/${vendorId}` } as never);

  useEffect(() => {
    void trackPortal('suppliers_list_opened', { filter: search.filter ? 'to_pay' : 'all' });
  }, [search.filter]);

  const addButton = writable ? (
    <Button type="button" variant="primary" size="sm" data-testid="supplier-add" onClick={() => patch({ newSupplier: true })}>
      {t('hosted.suppliers.add')}
    </Button>
  ) : null;

  const columns = useMemo<Column<SupplierOverviewItem>[]>(
    () => [
      {
        key: 'name', phone: 'title',
        header: t('hosted.cheques.columns.supplier'),
        cell: (row) => {
          const category = categories.data?.find((c) => c.id === row.categoryId)?.name;
          return (
            <>
              <Link to={`/p/${profile.id}/vendors/${row.vendorId}` as never} dir="auto">
                {row.name}
              </Link>
              {category && <div className="hp-muted" dir="auto">{category}</div>}
            </>
          );
        },
      },
      { key: 'toPay', phone: 'detail', header: t('hosted.suppliers.toPay'), numeric: true, cell: (row) => money(row.toPay) },
      { key: 'year', phone: 'amount', header: t('hosted.vendorPage.thisYear'), numeric: true, cell: (row) => money(row.spentThisYear) },
    ],
    [t, profile.id, categories.data],
  );

  return (
    <>
      <PageHeader title={t('hosted.suppliers.title')}>
        <div className="hp-search">
          <SearchInput value={search.q ?? ''} onChange={(q) => patch({ q: q || undefined })} placeholder={t('hosted.suppliers.search')} />
        </div>
        {addButton}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <FilterBar>
        <SegmentedTabs<'all' | 'to-pay'>
          label={t('hosted.suppliers.title')}
          options={[
            { value: 'all', label: t('hosted.filters.all') },
            { value: 'to-pay', label: t('hosted.suppliers.toPay') },
          ]}
          value={search.filter ?? 'all'}
          onChange={(next) => patch({ filter: next === 'all' ? undefined : next })}
        />
        <CategoryFilter value={search.category} options={categories.data ? new Map(categories.data.map((c) => [c.id, c])) : undefined} onChange={(category) => patch({ category })} />
      </FilterBar>
      <QueryView queries={[list]} data={list.data} isEmpty={(d) => d.total === 0} empty={<Empty title={t('hosted.suppliers.empty')} action={addButton} />}>
        {(d) =>
          d.items.length === 0 ? (
            <NoMatch onClear={() => setSearch({})} />
          ) : (
            <>
              <HostedTable label={t('hosted.suppliers.title')} columns={columns} rows={d.items} rowKey={(row) => row.vendorId} onRowClick={(row) => open(row.vendorId)} />
              <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
            </>
          )
        }
      </QueryView>
      {search.newSupplier && writable && (
        <AddSupplierDrawer
          profileId={profile.id}
          onClose={() => patch({ newSupplier: undefined })}
          onAdded={open}
        />
      )}
    </>
  );
}
