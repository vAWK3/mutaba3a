import { useMemo, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, CustomerSummary } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { INCOME_DOC_STATES, splitIncomeDrawer, type ClientDetailSearch, type ClientTab, type DocumentsListSearch } from '../../data/filters';
import { canAddClient, incomeAffordancesFor, redateAffordancesFor } from '../../data/incomeAffordances';
import { ADD_BUTTON_ATTR, IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { ClientBusinessDetails } from '../../components/ClientBusinessDetails';
import { IssuedDocumentsPage } from './IssuedDocuments';
import { IncomeDocumentsList, type IncomeListSearch } from './IncomeDocumentsList';
import { useIncomeViewFacts } from './incomeViews';
import { DeliveryNoteMonthLine } from './issued/DeliveryNoteMonthLine';
import { useUnappliedReceived } from '../../data/incomeQueries';
import { useCustomer, useCustomerSummary, useProjectDirectory } from '../../data/queries';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { OfficeWriterLine } from '../../components/OfficeWriterLine';
import { DocumentsList } from './DocumentsList';
import { ClientMatters, MatterDrawer } from './ClientMatters';
import { ClientProjects } from './ClientProjects';
import { ClientOfficeMatters } from './ClientOfficeMatters';
import { onlyProjects } from '../../data/matters';
import { ProjectDrawer } from '../../components/ProjectDrawer';
import { customerProjectRows } from '../../data/projects';
import { usePortalNav, useProjectsV2 } from '../../session/features';
import { hasMatterMoney, matterMoneyRows } from '../../data/entityHomes';
import { LedgerCard } from '../../components/ledger/LedgerCard';
import { StatementDrawer } from '../../components/ledger/StatementDrawer';
import { PageHeader, StatusBadge } from './shared';
import { IssueFirstActions, IssueFirstActionsSkeleton } from '../../components/IssueFirstActions';
import { useIssueFirstLead } from '../../data/useIssueFirstLead';
import { CustomerPayMethodsRow } from '../../components/payMethods/CustomerPayMethods';
import { CustomerReminders } from '../../components/reminders/CustomerReminders';
import { CustomerCollectionsSection } from '../../components/collections/CustomerCollectionsSection';
import { collectionsFor } from '../../data/collectionRules';
import { canRemind, remindersOn } from '../../data/reminderRules';

/**
 * Client detail (hosted-portal.md §7.3, MUT-664): Ledger card (the default: every movement with its document and the
 * running balance), Documents (what was issued to the client, then its files) and Details (business details, the
 * per-currency summary and its matters). The tab and the tab's filters live in one search object.
 */

interface ClientDetailPageProps {
  customerId: string;
  search: ClientDetailSearch;
  setSearch: (next: ClientDetailSearch) => void;
}

const CLIENT_TAB_ORDER: readonly ClientTab[] = ['ledger', 'documents', 'malafat', 'matters', 'details'];

export function ClientDetailPage({ customerId, search, setSearch }: ClientDetailPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const customer = useCustomer(profile.id, customerId);
  // MUT-2030 (layout C): a business profile's client lists its income as documents with a state word.
  const layoutC = useIncomeViewFacts().documents === true;
  const summary = useCustomerSummary(profile.id, customerId);
  // MUT-2253: Matters is a tab only where the client has a matter with money on it.
  // MUT-1457 (projects_v2): the section is Projects, always there, and lists every project of the customer
  const projectsOn = useProjectsV2();
  const showMatters = projectsOn || hasMatterMoney(summary.data);
  const matterDirectory = useProjectDirectory(profile.id, projectsOn ? undefined : customerId, projectsOn ? 'all' : undefined);
  const projectRows = useMemo(() => (matterDirectory.data ? customerProjectRows(onlyProjects([...matterDirectory.data.values()]), customerId, summary.data) : []), [matterDirectory.data, customerId, summary.data]);
  const matterRows = useMemo(() => (summary.data && matterDirectory.data ? matterMoneyRows(summary.data, matterDirectory.data) : []), [summary.data, matterDirectory.data]);
  // MUT-2612 (ADR-793): Matters beside Projects, only for a customer Malafat has, or one with a matter waiting for it
  const showOfficeMatters = projectsOn && Boolean(profile.matters) && (customer.data?.externalReference?.provider === 'MALAFAT' || [...(matterDirectory.data?.values() ?? [])].some((p) => p.isMatter && p.customerId === customerId));
  const hidden = (value: ClientTab) => (value === 'matters' && !showMatters) || (value === 'malafat' && !showOfficeMatters);
  const tab: ClientTab = search.tab && !hidden(search.tab) ? search.tab : 'ledger';
  const currencies = (summary.data?.currencies ?? []).map((b) => b.currency as Currency);
  // MUT-1025: the currencies something is owed in; Record payment (several entries) shows only when there is one.
  const owedCurrencies = (summary.data?.currencies ?? []).filter((b) => typeof b.outstanding === 'string' && !isZeroDecimal(b.outstanding)).map((b) => b.currency as Currency);
  // MUT-133: drawer state lives beside the tab's filters, never in them (eng review R1).
  const { filters: withStatement, drawer } = splitIncomeDrawer(search);
  // MUT-9: the statement drawer's key sits beside the filters too.
  const { statement: statementOpen, matter: openMatter, newProject: newProjectOpen, ...rest } = withStatement;
  // MUT-361: nothing to add, settle or re-date on a read-only profile.
  const { writable } = useWriteGate();
  const features = useMe().user.features;
  const { kinds, canSettle } = incomeAffordancesFor(profile, writable);
  const redate = redateAffordancesFor(profile, writable);
  const nav = usePortalNav();
  // The header copy carries ADD_BUTTON_ATTR (focus returns there after a save); the empty state reuses it without.
  const openAdd = () => setSearch({ ...rest, newIncome: kinds.includes('owed') ? 'owed' : kinds[0] });
  const ledgerCurrency = search.currency as Currency | undefined;
  const settleCurrency = ledgerCurrency && owedCurrencies.includes(ledgerCurrency) ? ledgerCurrency : owedCurrencies[0];
  const recordPayment =
    canSettle && settleCurrency ? (
      <Button variant="secondary" size="sm" onClick={() => setSearch({ ...rest, settleClient: settleCurrency })} data-testid="settle-client-open">
        {t('hosted.settleClient.button')}
      </Button>
    ) : undefined;
  // MUT-412: money received earlier and not yet applied, where something is owed in that currency (the pill's two conditions).
  const unapplied = useUnappliedReceived(profile.id, customerId, canSettle);
  const looseFor = (currency: Currency) => {
    if (!owedCurrencies.includes(currency)) return null;
    const money = (unapplied.data ?? []).filter((p) => p.currency === currency);
    const oldest = money[0];
    return oldest ? { amount: oldest.unallocated, more: money.length - 1, onApply: () => setSearch({ ...rest, settleClient: currency, applyPayment: oldest.id }) } : null;
  };
  const first = useIssueFirstLead();
  const addButton = (header: boolean) =>
    kinds.length > 0 ? (
      <Button variant="primary" size="sm" onClick={openAdd} {...(header ? { [ADD_BUTTON_ATTR]: '' } : {})}>
        {t('hosted.income.add')}
      </Button>
    ) : undefined;

  const notFound = (
    <Empty
      title={t('hosted.client.notFound.title')}
      action={<Link to={`/p/${profile.id}/clients`}>{t('hosted.client.back')}</Link>}
    />
  );

  return (
    <QueryView queries={[customer]} data={customer.data} loading={<Skeleton strip />} notFound={notFound}>
      {(client) => (
        <>
          <PageHeader help="customer" title={client.name} back={{ to: `/p/${profile.id}/clients`, label: t('hosted.client.back') }}>
            <span className="hp-page-header-actions">
              {/* MUT-1730 (design §17.2): the office's customer opens the client's book. */}
              {client.clientBook && (
                <Link to="/client-books/$profileId" params={{ profileId: client.clientBook.profileId }} className="btn btn-secondary btn-sm" data-testid="client-book-link">
                  {t('hosted.client.clientBook')} ›
                </Link>
              )}
              {first.loading && <IssueFirstActionsSkeleton />}
              {first.lead && kinds.length > 0 ? (
                <>
                  {recordPayment}
                  <IssueFirstActions from="customer_page" customerId={client.id} onRecord={openAdd} />
                </>
              ) : (
                !first.loading && (
                  <>
                    {recordPayment}
                    {addButton(true)}
                  </>
                )
              )}
            </span>
          </PageHeader>
          <OfficeWriterLine createdBy={client.createdBy} at={client.updatedAt} />
          {client.kind === 'BUSINESS' && client.contactName && (
            <p className="hp-muted" dir="auto" data-testid="client-contact-line">
              {t('hosted.client.business.contact', { name: client.contactName })}
            </p>
          )}
          <SegmentedTabs<ClientTab>
            className="hp-tabs"
            options={CLIENT_TAB_ORDER.filter((value) => !hidden(value)).map((value) => ({ value, label: t(value === 'malafat' ? 'hosted.mattersPage.title' : `hosted.client.tabs.${value}`) }))}
            value={tab}
            onChange={(next) => setSearch({ tab: next === 'ledger' ? undefined : next })}
          />
          {tab === 'ledger' &&
            remindersOn(features) &&
            summary.data &&
            (() => {
              const history = <CustomerReminders profile={profile} customerId={customerId} customerName={client.name} blocks={summary.data!.currencies} lastRemindedAt={client.lastRemindedAt} canRemind={canRemind(profile, writable, features)} />;
              // MUT-2324: with Collections on, the chase card is this area; the plain history stays where nothing is late.
              return collectionsFor(profile, features) ? <CustomerCollectionsSection profile={profile} customerId={customerId} customerName={client.name} fallback={history} /> : history;
            })()}
          {tab === 'ledger' && <CustomerPayMethodsRow profile={profile} customerId={customerId} customerName={client.name} />}
          {tab === 'ledger' && (
            <QueryView queries={[summary]} data={summary.data} loading={<Skeleton strip />}>
              {() => (
                <LedgerCard
                  profileId={profile.id}
                  customerId={customerId}
                  currencies={currencies}
                  currency={search.currency as Currency | undefined}
                  period={search.period ?? 'all'}
                  writable={writable}
                  onChange={(next) => setSearch({ ...rest, currency: next.currency, period: next.period === 'all' ? undefined : next.period })}
                  onExport={() => setSearch({ ...rest, statement: true })}
                  loose={canSettle ? looseFor : undefined}
                  openLine={(line) => {
                    // A row opens what can be done with it here: record a payment on what is still owed, else re-date it.
                    // MUT-2553: with the sidebar on an unpaid entry opens as it does in Income: its date, Reduce, Won't be paid and Record payment.
                    const asInIncome = nav && line.kind === 'CHARGE' && redate.owed && line.origin.type === 'ADJUSTMENT';
                    if (line.kind === 'CHARGE' && canSettle && !asInIncome && !isZeroDecimal(line.outstanding)) return () => setSearch({ ...rest, settle: line.receivableId });
                    if (line.kind === 'CHARGE' && redate.owed) return () => setSearch({ ...rest, income: line.receivableId });
                    if (line.kind === 'PAYMENT' && redate.payments) return () => setSearch({ ...rest, payment: line.paymentId });
                    return null;
                  }}
                />
              )}
            </QueryView>
          )}
          {tab === 'documents' && (
            <>
              {/* MUT-570 / MUT-664: what was issued to the client (with what is settled), then the client's files */}
              {layoutC ? (
                <>
                {/* MUT-2171: IssuedDocumentsPage draws this line itself; this list has to ask for it */}
                <DeliveryNoteMonthLine profile={profile} customerId={client.id} />
                <IncomeDocumentsList
                  profile={profile}
                  customerId={client.id}
                  state={(INCOME_DOC_STATES as readonly string[]).includes(search.state ?? '') ? (search.state as (typeof INCOME_DOC_STATES)[number]) : 'all'}
                  search={search as IncomeListSearch}
                  onChange={(patch) => setSearch({ tab, ...(search.kind ? { kind: search.kind } : {}), ...(search.state ? { state: search.state } : {}), ...(search.doc ? { doc: search.doc } : {}), ...patch } as ClientDetailSearch)}
                />
                </>
              ) : (
                profile.type !== 'PERSONAL' && <IssuedDocumentsPage profile={profile} customerId={client.id} search={search as DocumentsListSearch} setSearch={(next) => setSearch({ tab, ...(search.kind ? { kind: search.kind } : {}), ...next })} />
              )}
              <DocumentsList fixedCustomerId={customerId} filters={{ kind: search.kind }} setFilters={(f) => setSearch({ tab, kind: f.kind })} />
            </>
          )}
          {tab === 'malafat' && <ClientOfficeMatters profileId={profile.id} customerId={customerId} />}
          {tab === 'matters' && projectsOn && <ClientProjects rows={projectRows} profileId={profile.id} onNew={writable && canAddClient(profile, writable) ? () => setSearch({ ...rest, tab, newProject: true }) : undefined} />}
          {tab === 'matters' && projectsOn && newProjectOpen && writable && (
            <ProjectDrawer profileId={profile.id} customerId={customerId} onClose={() => setSearch({ ...rest, tab })} onSaved={() => setSearch({ ...rest, tab })} />
          )}
          {tab === 'matters' && !projectsOn && <ClientMatters rows={matterRows} onOpen={(projectId) => setSearch({ ...rest, tab, matter: projectId })} />}
          {tab === 'matters' && !projectsOn && openMatter && (
            <MatterDrawer profileId={profile.id} customerId={customerId} rows={matterRows.filter((r) => r.projectId === openMatter)} onClose={() => setSearch({ ...rest, tab })} />
          )}
          {tab === 'details' && (
            <>
              <ClientBusinessDetails profileId={profile.id} client={client} writable={canAddClient(profile, writable)} />
              <ClientSummary customerId={customerId} notFound={notFound} />
            </>
          )}
          {statementOpen && tab === 'ledger' && currencies.length > 0 && (
            <StatementDrawer
              profileId={profile.id}
              customerId={customerId}
              clientName={client.name}
              currencies={currencies}
              period={search.period ?? 'all'}
              currency={search.currency as Currency | undefined}
              // MUT-665: the live link is the owner's to publish (the server answers 403 to anyone else).
              owner={profile.owned}
              onClose={() => setSearch(rest)}
            />
          )}
          <IncomeDrawerHost
            profile={profile}
            drawer={drawer}
            defaultCustomerId={customerId}
            onClose={() => setSearch(rest)}
            onOpen={(next) => setSearch({ ...rest, ...next })}
            // Already on this client: "See this client's payments" is its own Payments tab.
            settleCurrencies={owedCurrencies}
          />
        </>
      )}
    </QueryView>
  );
}

function ClientSummary({ customerId, notFound }: { customerId: string; notFound: ReactNode }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const summary = useCustomerSummary(profile.id, customerId);

  return (
    <>
      <ReadOnlyNotice profile={profile} />
      <QueryView queries={[summary]} data={summary.data} loading={<Skeleton strip />} notFound={notFound}>
        {(s) => (
          <>
            <p className="hp-asof">
              {s.lastPaymentOn ? t('hosted.client.lastPayment', { date: formatDay(s.lastPaymentOn, language) }) : t('hosted.client.noPayments')}
            </p>
            {s.currencies.map((block) => (
              <CurrencyBlock key={block.currency} block={block} />
            ))}
          </>
        )}
      </QueryView>
    </>
  );
}

type CurrencyBlockData = CustomerSummary['currencies'][number];

/** Details' per-currency strip. MUT-2253: the matters table moved to the Matters tab. */
function CurrencyBlock({ block }: { block: CurrencyBlockData }) {
  const { t } = useLanguage();
  const currency = block.currency;
  return (
    <section className="hp-currency-block" aria-label={currency}>
      <div className="hp-strip" role="group" aria-label={currency}>
        {(['outstanding', 'overdue', 'dueToday', 'notYetDue', 'unallocated'] as const).map((key) => (
          <div className="hp-stat" key={key}>
            <span className="hp-stat-label">{t(`hosted.client.${key}`)}</span>
            <span className="hp-stat-value">
              <DecimalAmount value={block[key]} currency={currency} />
            </span>
          </div>
        ))}
        <span className="hp-strip-status">
          <StatusBadge family="customer" status={block.status} />
        </span>
      </div>
    </section>
  );
}
