import { EmptyGuide } from '../../components/emptyGuide/EmptyGuide';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import type { EmptyGuideState } from '../../components/emptyGuide/useEmptyGuide';
import { Button } from '../../../components/ui/Button';
import { AddClientDrawer } from '../../components/AddClientDrawer';
import { useMemo, useState, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, Customer, OrganizationSummary } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import type { ClientsFilters } from '../../data/filters';
import { useCustomerDirectory, useOrganizationSummary } from '../../data/queries';
import { useCustomerBalances, type ClientBalances } from '../../data/statementQueries';
import { ClientBalance } from '../../components/ledger/ClientBalance';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { MalafatClientsCard } from '../../components/MalafatPortal';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { writerOf, type OfficeWriterOf } from '../client-books/clientBookWriteRules';
import { minorOf } from '../../data/entityHomes';
import { useProfile, useWriteGate } from '../../session/me';
import { usePortalNav } from '../../session/features';
import { PageHeader, ShowMore, StatusBadge, laterDay } from './shared';

/**
 * Clients (hosted-portal.md §7.3): every client of the profile with what it owes
 * per currency. The directory is loaded whole (cursor pages of 200) so the name
 * search is instant; rows are revealed 50 at a time.
 */

interface ClientRow {
  id: string;
  name: string;
  /** MUT-1777: the accountant's office added or amended this client (customers carry no creator, so always «Added by»). */
  writer: OfficeWriterOf | null;
  amounts: { currency: Currency; outstanding: string; overdue: string }[];
  lastPaymentOn: string | null;
  status: string | null;
}

const CHUNK = 50;
const STATUS_WEIGHT: Record<string, number> = { OVERDUE: 3, OUTSTANDING: 2, UP_TO_DATE: 1, SETTLED: 0 };

function shape(customers: Map<string, Customer>, summary: OrganizationSummary, locale: string): ClientRow[] {
  const rows = new Map<string, ClientRow>();
  for (const customer of customers.values()) {
    rows.set(customer.id, { id: customer.id, name: customer.name, writer: writerOf(customer, null), amounts: [], lastPaymentOn: null, status: null });
  }
  for (const block of summary.currencies) {
    for (const line of block.customers) {
      const row = rows.get(line.customerId);
      if (!row) continue;
      if (!isZeroDecimal(line.outstanding) || !isZeroDecimal(line.overdue)) {
        row.amounts.push({ currency: block.currency, outstanding: line.outstanding, overdue: line.overdue });
      }
      row.lastPaymentOn = laterDay(row.lastPaymentOn, line.lastPaymentOn);
      if (row.status === null || (STATUS_WEIGHT[line.status] ?? 0) > (STATUS_WEIGHT[row.status] ?? 0)) row.status = line.status;
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** Most owed first: the profile's currency, then each other currency in turn, then the name (never summed, ADR-004). */
function mostOwedFirst(rows: ClientRow[], currency: string): ClientRow[] {
  const order = [currency, ...[...new Set(rows.flatMap((r) => r.amounts.map((a) => a.currency as string)))].filter((c) => c !== currency).sort()];
  const owed = (row: ClientRow, code: string) => minorOf(row.amounts.find((a) => a.currency === code)?.outstanding ?? '0');
  const compare = (a: ClientRow, b: ClientRow, code: string) => {
    const diff = owed(b, code) - owed(a, code);
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  };
  // Stable over the name order `shape` returns, so equal amounts stay by name.
  return [...rows].sort((a, b) => order.reduce((diff, code) => diff || compare(a, b, code), 0));
}

export function ClientsPage({ filters, setFilters }: { filters: ClientsFilters; setFilters: (next: ClientsFilters) => void }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const { writable } = useWriteGate();
  const openNew = () => setFilters({ ...filters, newClient: true });
  const addButton = writable ? (
    <Button variant="primary" size="sm" onClick={openNew}>
      {t('hosted.clients.add')}
    </Button>
  ) : null;
  const directory = useCustomerDirectory(profile.id);
  const summary = useOrganizationSummary(profile.id);
  // MUT-774: the balance column; the list waits for it too, so the column never fills in after the rows.
  const balances = useCustomerBalances(profile.id);
  const data = directory.data && summary.data && balances.data ? { customers: directory.data, summary: summary.data, balances: balances.data } : undefined;
  const searchBox = useRef<HTMLDivElement>(null);
  // MUT-1455: the empty page's guide row (MUT-1432). `empty` only for an unfiltered, loaded, writable, empty list.
  const guideState: EmptyGuideState = !data || filters.q ? 'unknown' : data.customers.size > 0 ? 'data' : writable ? 'empty' : 'unknown';

  return (
    <>
      <PageHeader help="customers" title={t('hosted.clients.title')}>
        <div className="hp-search" ref={searchBox}>
          <SearchInput value={filters.q ?? ''} onChange={(q) => setFilters({ ...filters, q: q || undefined })} placeholder={t('hosted.clients.search')} />
        </div>
        <ExportListButton profile={profile} list="customers" filters={{ q: filters.q?.trim() }} />
        {addButton}
      </PageHeader>
      <QueryView
        queries={[directory, summary, balances]}
        data={data}
        isEmpty={({ customers }) => customers.size === 0}
        empty={<Empty title={t('hosted.clients.empty.title')} action={addButton} />}
      >
        {({ customers, summary: s, balances: b }) => (
          <>
            {/* One Malafat suggestion beside a loaded list, never while searching (MUT-191) */}
            <MalafatClientsCard customers={customers} query={filters.q} onGone={() => searchBox.current?.querySelector('input')?.focus()} />
            <ClientsTable customers={customers} summary={s} balances={b} query={filters.q} />
          </>
        )}
      </QueryView>
      <EmptyGuide page="customers" state={guideState} />
      {filters.newClient && writable && <AddClientDrawer profileId={profile.id} onClose={() => setFilters({ ...filters, newClient: undefined })} />}
    </>
  );
}

function ClientsTable({ customers, summary, balances, query }: { customers: Map<string, Customer>; summary: OrganizationSummary; balances: ClientBalances; query?: string }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const [shown, setShown] = useState(CHUNK);

  // MUT-2551: with the new navigation, who owes most comes first and each currency's total stands above the list.
  const nav = usePortalNav() && profile.business;
  const all = useMemo(() => {
    const rows = shape(customers, summary, language);
    return nav ? mostOwedFirst(rows, profile.defaultCurrency) : rows;
  }, [customers, summary, language, nav, profile.defaultCurrency]);
  const rows = useMemo(() => {
    const needle = query?.trim().toLocaleLowerCase(language);
    return needle ? all.filter((row) => row.name.toLocaleLowerCase(language).includes(needle)) : all;
  }, [all, query, language]);

  const columns = useMemo<Column<ClientRow>[]>(
    () => [
      { key: 'name', phone: 'title', header: t('hosted.clients.columns.name'), cell: (row) => (
          <>
            <Link to={`/p/${profile.id}/clients/${row.id}`}>{row.name}</Link>
            {row.writer && (
              <>
                {' '}
                <OfficeWroteMark writer={row.writer} />
              </>
            )}
          </>
        ),
      },
      // MUT-774 (wireframe A): one Balance column, one line per currency stacked, never summed; below zero "Client in credit".
      {
        key: 'balance',
        header: t('hosted.clients.columns.balance'),
        numeric: true,
        cell: (row) => {
          const lines = balances.get(row.id);
          return lines?.length ? lines.map((b) => <ClientBalance key={b.currency} balance={b.balance} currency={b.currency} />) : '—';
        },
      },
      {
        key: 'outstanding', phone: 'amount',
        header: t('hosted.clients.columns.outstanding'),
        numeric: true,
        cell: (row) => (row.amounts.length ? row.amounts.map((a) => <div key={a.currency}><DecimalAmount value={a.outstanding} currency={a.currency} /></div>) : '—'),
      },
      {
        key: 'overdue',
        header: t('hosted.clients.columns.overdue'),
        numeric: true,
        cell: (row) => (row.amounts.length ? row.amounts.map((a) => <div key={a.currency}><DecimalAmount value={a.overdue} currency={a.currency} /></div>) : '—'),
      },
      { key: 'lastPayment', phone: 'detail', header: t('hosted.clients.columns.lastPayment'), cell: (row) => formatDay(row.lastPaymentOn, language) },
      { key: 'status', phone: (row) => (row.status === 'OVERDUE' ? 'detail' : 'hide'), header: t('hosted.clients.columns.status'), cell: (row) => (row.status ? <StatusBadge family="customer" status={row.status} /> : '—') },
    ],
    [t, language, profile.id, balances],
  );

  if (rows.length === 0) return <Empty title={t('hosted.clients.noMatch', { query: query ?? '' })} />;
  return (
    <>
      {nav && (
        <div className="hp-strip" role="group" aria-label={t('hosted.clients.columns.outstanding')} data-testid="customers-owed-total">
          {summary.currencies
            .filter((block) => !isZeroDecimal(block.outstanding))
            .map((block) => (
              <div className="hp-stat" key={block.currency}>
                <span className="hp-stat-label">{t('hosted.clients.columns.outstanding')}</span>
                <span className="hp-stat-value">
                  <DecimalAmount value={block.outstanding} currency={block.currency} />
                </span>
              </div>
            ))}
        </div>
      )}
      <HostedTable label={t('hosted.clients.title')} columns={columns} rows={rows.slice(0, shown)} rowKey={(row) => row.id} />
      <ShowMore hasMore={rows.length > shown} loading={false} onMore={() => setShown((n) => n + CHUNK)} />
    </>
  );
}
