import { useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { FLASH_MS } from '../../../lib/savedFlashStore';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, LedgerReportName } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { SectionTabs } from '../../components/SectionTabs';
import { useHeldEvents, useLedgerAccounts, useLedgerBooks } from '../../data/ledgerQueries';
import { todayInZone } from '../../format/dates';
import { AccountPicker } from './AccountPicker';
import { AccountsDrawer } from './AccountsDrawer';
import { BooksGate } from './BooksGate';
import { CloseDrawer } from './CloseDrawer';
import { HeldEventsDrawer } from './HeldEventsDrawer';
import { Journal } from './Journal';
import { LedgerDrawer } from './LedgerDrawer';
import { ManualEntryDrawer } from './ManualEntryDrawer';
import { ReportDownloads } from './ReportDownloads';
import { BalanceSheet, ProfitAndLoss, TrialBalance } from './Reports';
import { LedgerContext, useLedger, type LedgerHost, type LedgerScope } from './ledgerContext';
import type { LedgerReport } from './ledgerRules';
import { useLedgerNav } from './useLedgerNav';
import './ledger.css';

/**
 * MUT-1288 (epic MUT-1277, layout B; `.claude/designs/mut-1277/ux-refined.md`): the books. The trial balance first and everything
 * drills: an account's card, the journal entry behind a line, the record behind the entry. Figures are the server's.
 */

const REPORTS: readonly LedgerReport[] = ['tb', 'pl', 'bs', 'journal'];
const FILE: Record<Exclude<LedgerReport, 'journal'>, LedgerReportName> = { tb: 'trial-balance', pl: 'profit-and-loss', bs: 'balance-sheet' };
const VIEW_EVENT: Record<LedgerReport, string> = { tb: 'trial_balance', pl: 'profit_and_loss', bs: 'balance_sheet', journal: 'journal' };

export interface LedgerViewProps extends LedgerHost {
  /** The page's own keys, for the links between reports (the period, the view). */
  keep: Record<string, string>;
  /** Where this ledger lives. */
  path: string;
}

export function LedgerView({ keep, path, ...host }: LedgerViewProps) {
  const { door } = host;
  const books = useLedgerBooks(door).data;
  if (!books) return null;
  if (books.books?.status !== 'ACTIVE') return <BooksGate door={door} state={books} writes={host.writes} />;
  return <Books host={host} currency={books.books.homeCurrency as Currency} keep={keep} path={path} />;
}

function Books({ host, currency, keep, path }: { host: LedgerHost; currency: Currency; keep: Record<string, string>; path: string }) {
  const { search, setSearch, up, close } = useLedgerNav();
  const { from, to } = host.period;
  const { basis } = search;
  const report: LedgerReport = search.lv ?? 'tb';
  const query = useMemo(() => ({ from, to, ...(basis ? { basis } : {}) }), [from, to, basis]);
  const scope: LedgerScope = { ...host, search, setSearch, currency, query };
  const [flashed, setFlashed] = useState<string | null>(null);
  useEffect(() => trackLedger('ledger_view_opened', { view: VIEW_EVENT[report] }), [report]);

  const posted = (id: string) => {
    setFlashed(id);
    window.setTimeout(() => setFlashed((now) => (now === id ? null : now)), FLASH_MS);
    close();
  };
  const today = todayInZone('Asia/Jerusalem');
  return (
    <LedgerContext.Provider value={scope}>
      <Head report={report} keep={keep} path={path} />
      {report === 'tb' ? <TrialBalance /> : report === 'pl' ? <ProfitAndLoss /> : report === 'bs' ? <BalanceSheet /> : <Journal flashed={flashed} />}
      {host.covered ? null : search.newEntry && host.writes ? (
        <ManualEntryDrawer defaultDate={today >= from && today <= to ? today : to} onClose={close} onPosted={posted} />
      ) : search.ledger === 'accounts' ? (
        <AccountsDrawer onClose={close} />
      ) : search.ledger === 'held' ? (
        <HeldEventsDrawer onClose={close} />
      ) : search.ledger === 'close' ? (
        <CloseDrawer onClose={close} />
      ) : search.account || search.gl ? (
        <LedgerDrawer onUp={up} onClose={close} />
      ) : null}
    </LedgerContext.Provider>
  );
}

function Head({ report, keep, path }: { report: LedgerReport; keep: Record<string, string>; path: string }) {
  const { t } = useLanguage();
  const tp = useTp();
  const { door, period, search, setSearch, writes } = useLedger();
  const accounts = useLedgerAccounts(door).data?.items ?? [];
  const held = useHeldEvents(door).data?.items.length ?? 0;
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      picker.current?.querySelector('input')?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <SectionTabs
        label={t('hosted.ledgerBooks.tab')}
        tabs={REPORTS.map((r) => ({ to: path, label: t(`hosted.ledgerBooks.reports.${r}`), current: r === report, replace: true, search: { ...keep, ...(search.basis ? { basis: search.basis } : {}), ...(r === 'tb' ? {} : { lv: r }) } }))}
      />
      {held > 0 && (
        <p className="hp-banner hp-banner-warning" data-testid="ledger-held">
          <span>
            {tp('hosted.ledgerBooks.held', held)}{' '}
            <button type="button" className="hp-link-button" onClick={() => setSearch({ ledger: 'held' }, 'push')}>
              {t(writes ? 'hosted.ledgerBooks.map' : 'hosted.ledgerBooks.open')}
            </button>
          </span>
        </p>
      )}
      <div className="hp-gl-head">
        <h2>
          {t(`hosted.ledgerBooks.reports.${report}`)} <span className="hp-muted">{period.label}</span>
        </h2>
        {report !== 'journal' && search.basis !== 'cash' && (
          <div className="hp-gl-jump" ref={picker}>
            <AccountPicker jump accounts={accounts} value={null} ariaLabel={t('hosted.ledgerBooks.findAccount')} placeholder={t('hosted.ledgerBooks.findAccount')} onPick={(account) => setSearch({ account, gl: undefined }, 'push')} />
          </div>
        )}
      </div>
    </>
  );
}

/** The side pane's part: basis, the open report's files, and the two pages that change the books. */
export function LedgerSide({ door, period }: Pick<LedgerHost, 'door' | 'period'>) {
  const { t } = useLanguage();
  const { search, setSearch } = useLedgerNav();
  if (useLedgerBooks(door).data?.books?.status !== 'ACTIVE') return null;
  const report: LedgerReport = search.lv ?? 'tb';
  return (
    <>
      {report !== 'journal' && (
        <>
          <SegmentedControl<'accrual' | 'cash'>
            ariaLabel={t('hosted.ledgerBooks.basis')}
            value={search.basis ?? 'accrual'}
            onChange={(basis) => setSearch({ basis: basis === 'cash' ? 'cash' : undefined })}
            options={(['accrual', 'cash'] as const).map((value) => ({ value, label: t(`hosted.ledgerBooks.${value}`) }))}
          />
          <ReportDownloads door={door} report={FILE[report]} query={{ from: period.from, to: period.to, ...(search.basis ? { basis: search.basis } : {}) }} />
        </>
      )}
      <div className="hp-gl-side-rows">
        {(['accounts', 'close'] as const).map((panel) => (
          <button key={panel} type="button" className="hp-link-button" onClick={() => setSearch({ ledger: panel }, 'push')} data-testid={`ledger-open-${panel}`}>
            {t(`hosted.ledgerBooks.${panel}`)}
          </button>
        ))}
      </div>
    </>
  );
}
