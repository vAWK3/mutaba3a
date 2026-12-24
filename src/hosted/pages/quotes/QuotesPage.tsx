import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useQuotesViewed } from '../../analytics/quoteRounds';
import { api, type Currency, type HostedProfile, type Schemas } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { DateFilter, FilterBar, PickFilter } from '../../components/FilterControls';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useToast } from '../../components/Toast';
import { useCanIssue } from '../../data/issuingAccess';
import { issuesElsewhere } from '../../data/issuingQueries';
import { useCustomerDirectory } from '../../data/queries';
import { useQuotes } from '../../data/quotePlaceQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { IssuedDocumentPage } from '../views/IssuedDocuments';
import '../views/incomeDocuments.css';
import '../income/incomeList.css';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import { draftStart, QUOTE_STATES, quoteChipOf, quoteFiltersOf, quotesNarrowed, type QuoteFilters, type QuoteItem, type QuotesSearch, type QuoteState } from './quotesRules';

interface Row {
  key: string;
  customer: string | null;
  title: string;
  round: number;
  number: string;
  validUntil: string | null;
  currency: string;
  amount: string | null;
  chip: { label: string; tone: 'warning' | 'paid' | 'overdue' | 'neutral' } | null;
  open: () => void;
}

/**
 * MUT-2545 (epic MUT-2445, ADR-764): Quotes of the new navigation: one row per negotiation with its latest round, the
 * quotes not sent yet above them. States, search and filters are in the address; the server filters and counts the whole
 * list. No total is shown: an offer is not income.
 */
export function QuotesPage({ profile, search, setSearch }: { profile: HostedProfile; search: QuotesSearch; setSearch: (next: QuotesSearch) => void }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const navigate = useNavigate();
  const canIssue = useCanIssue(profile) && !issuesElsewhere(profile);
  const customers = useCustomerDirectory(profile.id);
  const filters = quoteFiltersOf(search);
  const state: QuoteState = filters.state ?? 'all';
  const list = useQuotes(profile.id, filters);
  const [start, setStart] = useState<IssueStart | null>(null);
  useQuotesViewed(state);

  const change = (patch: { [K in keyof QuoteFilters]: QuoteFilters[K] | undefined }) => setSearch(Object.fromEntries(Object.entries({ ...filters, ...patch }).filter(([, v]) => v !== undefined)) as QuotesSearch);
  const first = list.data?.pages[0];
  const counts = first?.counts;
  const newQuote = () => setStart({ docType: 'QUOTE' });
  const openDraft = async (id: string) => {
    try {
      setStart(draftStart(await api.quoteDraft(profile.id, id), todayInZone(profile.timezone)));
    } catch {
      toast(t('hosted.moneyPages.openFailed'));
      void list.refetch();
    }
  };
  const data = useMemo(() => (list.data ? { drafts: list.data.pages[0]!.drafts, items: list.data.pages.flatMap((p) => p.items) } : undefined), [list.data]);
  const chipOf = (item: QuoteItem): Row['chip'] => {
    const chip = quoteChipOf(item);
    return chip && { label: t(chip.key === 'expired' ? 'hosted.quotesPage.expired' : `hosted.quotesPage.state.${chip.key}`), tone: chip.tone };
  };
  const draftRow = (d: Schemas['QuoteDraftItem']): Row => ({ key: d.id, customer: d.customerName, title: d.title, round: d.round, number: '', validUntil: d.validUntil, currency: d.currency, amount: d.amount, chip: { label: t('hosted.quotesPage.draft'), tone: 'neutral' }, open: () => void openDraft(d.id) });
  const quoteRow = (q: QuoteItem): Row => ({ key: q.id, customer: q.customerName, title: q.title, round: q.round, number: q.displayNumber, validUntil: q.validUntil, currency: q.currency, amount: q.amount, chip: chipOf(q), open: () => setSearch({ ...filters, doc: q.id }) });

  return (
    <>
      <PageHeader title={t('hosted.nav.places.quotes')}>
        {canIssue && (
          <Button variant="primary" onClick={newQuote} data-testid="quotes-new">
            {t('hosted.quotesPage.new')}
          </Button>
        )}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <SegmentedTabs<QuoteState>
        className="hp-tabs"
        label={t('hosted.nav.places.quotes')}
        options={QUOTE_STATES.filter((s) => s !== 'draft' || canIssue || state === 'draft').map((value) => ({ value, label: value === 'all' ? t('hosted.moneyPages.all') : t(`hosted.quotesPage.state.${value}`), ...(counts ? { count: counts[value] } : {}) }))}
        value={state}
        onChange={(next) => change({ state: next === 'all' ? undefined : next })}
      />
      <FilterBar className="hp-money-filters">
        <div className="hp-search">
          <SearchInput value={filters.q ?? ''} onChange={(q) => change({ q: q.trim() || undefined })} placeholder={t('hosted.quotesPage.search')} debounceMs={300} />
        </div>
        <PickFilter label={t('hosted.moneyPages.customer')} value={filters.customerId} options={customers.data} onChange={(customerId) => change({ customerId })} />
        <DateFilter label={t('hosted.filters.from')} value={filters.from} onChange={(from) => change({ from })} />
        <DateFilter label={t('hosted.filters.to')} value={filters.to} onChange={(to) => change({ to })} />
        <DateFilter label={t('hosted.issue.quote.validUntil')} value={filters.validTo} onChange={(validTo) => change({ validTo })} />
      </FilterBar>
      <QueryView
        queries={[list]}
        data={data}
        loading={<Skeleton rows={4} />}
        isEmpty={(d) => d.drafts.length + d.items.length === 0}
        empty={
          quotesNarrowed(filters) ? (
            <NoMatch onClear={() => setSearch(filters.state ? { state: filters.state } : {})} />
          ) : (
            <Empty
              title={t(state === 'all' ? 'hosted.quotesPage.empty' : 'hosted.moneyPages.nothing')}
              action={
                state === 'all' && canIssue ? (
                  <Button variant="primary" size="sm" onClick={newQuote} data-testid="quotes-empty-new">
                    {t('hosted.quotesPage.new')}
                  </Button>
                ) : undefined
              }
            />
          )
        }
      >
        {(d) => (
          <section className="hp-idoc-section" aria-label={t('hosted.nav.places.quotes')}>
            <div className="hp-idoc-head" aria-hidden="true">
              <span>{t('hosted.moneyPages.customer')}</span>
              <span>{t('hosted.issue.colDocument')}</span>
              <span>{t('hosted.issue.quote.validUntil')}</span>
              <span>{t('hosted.incomeDocuments.columns.state')}</span>
              <span>{t('hosted.issue.colAmount')}</span>
            </div>
            <ul className="hp-idoc-list">
              {[...d.drafts.map(draftRow), ...d.items.map(quoteRow)].map((row) => (
                <li key={row.key} className="hp-idoc-item" data-testid="quote-row">
                  <button type="button" className="hp-idoc-row press" onClick={row.open}>
                    <span className="hp-idoc-doc">
                      <bdi dir="auto">{row.customer ?? '—'}</bdi>
                      <span className="hp-idoc-paidby">
                        <bdi dir="auto">{row.title}</bdi>
                        {row.round > 1 && `${row.title ? ' · ' : ''}${t('hosted.quotesPage.round', { round: String(row.round) })}`}
                      </span>
                    </span>
                    <span className="hp-idoc-client">
                      <bdi dir="ltr">{row.number}</bdi>
                    </span>
                    <span className="hp-idoc-date">{row.validUntil ? formatDay(row.validUntil, language) : ''}</span>
                    <span className="hp-idoc-statecell">
                      {row.chip && (
                        <Badge variant={row.chip.tone} size="sm" data-testid="quote-row-chip">
                          {row.chip.label}
                        </Badge>
                      )}
                    </span>
                    <span className="hp-idoc-amount">{row.amount === null ? '—' : <DecimalAmount value={row.amount} currency={row.currency as Currency} />}</span>
                  </button>
                </li>
              ))}
            </ul>
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </section>
        )}
      </QueryView>
      {search.doc && (
        <Drawer title={t('hosted.issue.types.QUOTE')} onClose={() => setSearch(filters)} closeLabel={t('hosted.issue.list.panel.close')} size="document">
          <div data-testid="issued-panel">
            <IssuedDocumentPage key={search.doc} profile={profile} documentId={search.doc} justIssued={false} embedded />
          </div>
        </Drawer>
      )}
      {start && (
        <IssueDocumentDrawer
          profile={profile}
          start={start}
          onClose={() => setStart(null)}
          onIssued={(doc) => {
            setStart(null);
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never);
          }}
        />
      )}
    </>
  );
}
