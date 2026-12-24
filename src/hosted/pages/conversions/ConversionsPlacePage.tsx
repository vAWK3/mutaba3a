import { useEffect, useMemo } from 'react';
import { SearchInput } from '../../../components/filters/SearchInput';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Conversion, HostedProfile } from '../../api/client';
import { ConversionDrawer } from '../../components/ConversionDrawer';
import { CurrencyFilter, DateFilter, FilterBar } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { AnchoredNote, SavedNotice } from '../../components/SavedNotice';
import { useSavedFlashRows } from '../../../lib/useSavedFlash';
import { saveFeedbackPreset } from '../../../lib/motion/saveFeedbackPreset';
import { useAnchoredList } from '../../data/anchoredList';
import { useConversions } from '../../data/conversionQueries';
import type { SearchWriteOptions } from '../../data/filters';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useWriteGate } from '../../session/me';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import { rateText, searchConversions, type ConversionsPlaceSearch } from './conversionsPlace';
import { useHeldDelete } from './useHeldDelete';

/** MUT-2550 (epic MUT-2445): the Currency exchange place: what was given, what was received, the rate and the date. */
export function ConversionsPlacePage({ profile, search, setSearch }: { profile: HostedProfile; search: ConversionsPlaceSearch; setSearch: (next: ConversionsPlaceSearch, options?: SearchWriteOptions) => void }) {
  const { t, language } = useLanguage();
  const { writable: ungated } = useWriteGate();
  const writable = ungated && profile.access.expenses === 'read-write';
  const list = useConversions(profile.id, search);
  const { hidden, remove } = useHeldDelete(profile.id);
  const anchored = useAnchoredList(search, setSearch, list.error, () => void list.refetch());

  // A search looks at every exchange the filters leave, not only the pages already read.
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = list;
  useEffect(() => {
    if (search.q && hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [search.q, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  const rows = useMemo(
    () => (list.data ? searchConversions(list.data, search.q, (day) => formatDay(day, language)).filter((c) => !hidden.has(c.id)) : undefined),
    [list.data, search.q, hidden, language],
  );
  const ids = useMemo(() => (list.isError ? [] : (rows?.map((r) => r.id) ?? [])), [rows, list.isError]);
  const flashed = useSavedFlashRows('hosted-conversions', ids, { isLoading: !rows && !list.isError, isFetching: list.isFetching });
  const filtersKey = JSON.stringify({ ...search, newConversion: undefined, conversion: undefined });
  const narrowed = Boolean(search.q || search.currency || search.from || search.to);

  const columns = useMemo<Column<Conversion>[]>(
    () => [
      { key: 'date', phone: 'detail', header: t('hosted.conversions.columns.date'), cell: (c) => formatDay(c.occurredOn, language) },
      { key: 'gave', phone: 'title', header: t('hosted.conversionsPlace.gave'), numeric: true, cell: (c) => <DecimalAmount value={c.amount} currency={c.currency} /> },
      { key: 'got', phone: 'amount', header: t('hosted.conversionsPlace.got'), numeric: true, cell: (c) => <DecimalAmount value={c.toAmount} currency={c.toCurrency} /> },
      { key: 'rate', phone: 'detail', header: t('hosted.conversionsPlace.rate'), cell: (c) => <bdi dir="ltr">{rateText(c) ?? '—'}</bdi> },
    ],
    [t, language],
  );

  const patch = (change: Partial<ConversionsPlaceSearch>) => setSearch({ ...search, ...change });
  const closeDrawer = () => patch({ newConversion: undefined, conversion: undefined });
  const deleteHeld = (id: string) => {
    patch({ newConversion: undefined, conversion: undefined, anchor: search.anchor === id ? undefined : search.anchor });
    remove(id);
  };

  const addButton = writable ? (
    <Button type="button" variant="primary" size="sm" data-testid="conversion-add" onClick={() => patch({ newConversion: true, conversion: undefined })}>
      {t('hosted.conversionsPlace.add')}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title={t('hosted.conversions.title')}>
        <div className="hp-search">
          <SearchInput value={search.q ?? ''} onChange={(q) => patch({ q: q || undefined })} placeholder={t('hosted.conversionsPlace.search')} />
        </div>
        {addButton}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <FilterBar>
        <CurrencyFilter value={search.currency} onChange={(currency) => patch({ currency })} />
        <DateFilter label={t('hosted.filters.from')} value={search.from} onChange={(from) => patch({ from })} />
        <DateFilter label={t('hosted.filters.to')} value={search.to} onChange={(to) => patch({ to })} />
      </FilterBar>
      {search.anchor && !anchored.staleAnchor && <AnchoredNote onShowLatest={anchored.showLatest} focusRequest={anchored.focusRequest} />}
      <QueryView
        queries={anchored.staleAnchor ? [] : [list]}
        data={anchored.staleAnchor ? undefined : rows}
        isEmpty={(r) => r.length === 0 && !(search.q && hasNextPage)}
        empty={narrowed ? <NoMatch onClear={() => setSearch({})} /> : <Empty title={t('hosted.conversionsPlace.empty')} action={addButton} />}
      >
        {(r) => (
          <>
            <HostedTable
              label={t('hosted.conversions.title')}
              columns={columns}
              rows={r}
              rowKey={(row) => row.id}
              onRowClick={(row) => patch({ conversion: row.id, newConversion: undefined })}
              rowClassName={(row) => (flashed(row.id) ? 'row-flash' : undefined)}
            />
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      <SavedNotice kind="conversion" message={t('hosted.savedFlash.conversionSaved')} profileId={profile.id} onShow={anchored.show} anchor={search.anchor} filtersKey={filtersKey} listInError={list.isError && !anchored.staleAnchor} preset={saveFeedbackPreset(profile)} />
      {search.newConversion && writable && <ConversionDrawer profileId={profile.id} timezone={profile.timezone} onClose={closeDrawer} />}
      {search.conversion && (
        <ConversionDrawer key={search.conversion} profileId={profile.id} mode="edit" conversionId={search.conversion} timezone={profile.timezone} onClose={closeDrawer} onRequestDelete={deleteHeld} readOnly={!writable} />
      )}
    </>
  );
}
