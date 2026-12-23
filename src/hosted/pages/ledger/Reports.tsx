import { Fragment } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { LedgerTrialBalance } from '../../api/client';
import { QueryView, Skeleton } from '../../components/QueryView';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { useBalanceSheet, useProfitAndLoss, useTrialBalance } from '../../data/ledgerQueries';
import { trackLedger } from '../../analytics/portalAnalytics';
import { useLedger } from './ledgerContext';
import { groupByType, nameIn } from './ledgerRules';
import { Balance, Side } from './parts';

/** Opens an account's card; from the keyboard too, since the name is the row's own button. */
function useOpenAccount(from: 'trial_balance' | 'profit_and_loss' | 'balance_sheet') {
  const { setSearch } = useLedger();
  return (account: string) => {
    trackLedger('ledger_drilled', { from, to: 'account_card' });
    setSearch({ account, gl: undefined }, 'push');
  };
}

function AccountCells({ code, name, onOpen }: { code: string | null; name: string; onOpen: () => void }) {
  return (
    <>
      <td className="hp-gl-code">
        <bdi>{code}</bdi>
      </td>
      <th scope="row" className="hp-gl-account">
        <button type="button" className="row-link press" onClick={(event) => (event.stopPropagation(), onOpen())}>
          <bdi dir="auto">{name}</bdi>
        </button>
      </th>
    </>
  );
}

export function TrialBalance() {
  const { t, language } = useLanguage();
  const { door, query, currency, search, period } = useLedger();
  const report = useTrialBalance(door, query);
  const open = useOpenAccount('trial_balance');
  return (
    <QueryView<LedgerTrialBalance> queries={[report]} data={report.data} loading={<Skeleton rows={8} />} isEmpty={(d) => d.rows.length === 0} empty={<Nothing />}>
      {({ rows, totals }) => (
        <div className="table-wrapper hp-table-wrapper hp-gl-scroll">
          <table className="table hp-gl-table" aria-label={`${t('hosted.ledgerBooks.reports.tb')} · ${period.label}`}>
            <thead>
              <tr>
                <th scope="col">{t('hosted.ledgerBooks.code')}</th>
                <th scope="col">{t('hosted.ledgerBooks.account')}</th>
                {(['opening', 'debit', 'credit', 'closing'] as const).map((k) => (
                  <th key={k} scope="col" className="hp-num">
                    {t(`hosted.ledgerBooks.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            {groupByType(rows).map((group) => (
              <tbody key={group.type}>
                <tr className="hp-gl-group">
                  <th scope="rowgroup" colSpan={6}>
                    {t(`hosted.ledgerBooks.types.${group.type}`)}
                  </th>
                </tr>
                {group.rows.map((r) => (
                  <tr key={r.accountId} className={`clickable${search.account === r.accountId ? ' hp-row-open' : ''}`} onClick={() => open(r.accountId)} data-testid={`tb-${r.code ?? r.accountId}`}>
                    <AccountCells code={r.code} name={nameIn(r.names, language)} onOpen={() => open(r.accountId)} />
                    <td className="hp-num">{isZeroDecimal(r.opening) ? null : <Balance value={r.opening} currency={currency} />}</td>
                    <td className="hp-num">
                      <Side value={r.debit} currency={currency} />
                    </td>
                    <td className="hp-num">
                      <Side value={r.credit} currency={currency} />
                    </td>
                    <td className="hp-num">
                      <Balance value={r.closing} currency={currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>
                  {t('hosted.ledgerBooks.total')}
                  {/* Only when wrong: balanced books say nothing. */}
                  {!isZeroDecimal(totals.closing) && (
                    <span className="hp-gl-difference" role="status">
                      {t('hosted.ledgerBooks.difference')} <DecimalAmount value={totals.closing} currency={currency} />
                    </span>
                  )}
                </th>
                <td />
                <td className="hp-num">
                  <DecimalAmount value={totals.debit} currency={currency} />
                </td>
                <td className="hp-num">
                  <DecimalAmount value={totals.credit} currency={currency} />
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </QueryView>
  );
}

function Nothing() {
  const { t } = useLanguage();
  const { period } = useLedger();
  return <p className="hp-muted">{t('hosted.ledgerBooks.empty', { period: period.label })}</p>;
}

interface Section {
  key: string;
  title: string;
  rows: Array<{ accountId: string; code: string | null; names: { ar: string; en: string; he: string }; amount: string }>;
  /** A line that is no account: the result not yet closed into equity. */
  extra?: { label: string; amount: string };
  total: { label: string; amount: string };
}

function SectionsTable({ label, sections, result, from }: { label: string; sections: Section[]; result?: { label: string; amount: string }; from: 'profit_and_loss' | 'balance_sheet' }) {
  const { t, language } = useLanguage();
  const { currency, search } = useLedger();
  const open = useOpenAccount(from);
  return (
    <div className="table-wrapper hp-table-wrapper hp-gl-scroll">
      <table className="table hp-gl-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">{t('hosted.ledgerBooks.code')}</th>
            <th scope="col">{t('hosted.ledgerBooks.account')}</th>
            <th scope="col" className="hp-num">
              {t('hosted.ledgerBooks.amount')}
            </th>
          </tr>
        </thead>
        {sections.map((s) => (
          <Fragment key={s.key}>
            <tbody>
              <tr className="hp-gl-group">
                <th scope="rowgroup" colSpan={3}>
                  {s.title}
                </th>
              </tr>
              {s.rows.map((r) => (
                <tr key={r.accountId} className={`clickable${search.account === r.accountId ? ' hp-row-open' : ''}`} onClick={() => open(r.accountId)}>
                  <AccountCells code={r.code} name={nameIn(r.names, language)} onOpen={() => open(r.accountId)} />
                  <td className="hp-num">
                    <DecimalAmount value={r.amount} currency={currency} />
                  </td>
                </tr>
              ))}
              {s.extra && (
                <tr>
                  <td />
                  <th scope="row" className="hp-gl-account">
                    {s.extra.label}
                  </th>
                  <td className="hp-num">
                    <DecimalAmount value={s.extra.amount} currency={currency} />
                  </td>
                </tr>
              )}
              <tr className="hp-gl-subtotal">
                <th scope="row" colSpan={2}>
                  {s.total.label}
                </th>
                <td className="hp-num">
                  <DecimalAmount value={s.total.amount} currency={currency} />
                </td>
              </tr>
            </tbody>
          </Fragment>
        ))}
        {result && (
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                {result.label}
              </th>
              <td className="hp-num">
                <DecimalAmount value={result.amount} currency={currency} />
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function ProfitAndLoss() {
  const { t } = useLanguage();
  const { door, query, period } = useLedger();
  const report = useProfitAndLoss(door, query);
  const total = (section: string) => t('hosted.ledgerBooks.totalOf', { section });
  const [income, expenses] = [t('hosted.ledgerBooks.types.INCOME'), t('hosted.ledgerBooks.types.EXPENSE')];
  return (
    <QueryView queries={[report]} data={report.data} loading={<Skeleton rows={8} />} isEmpty={(d) => d.income.length + d.expenses.length === 0} empty={<Nothing />}>
      {(d) => (
        <SectionsTable
          from="profit_and_loss"
          label={`${t('hosted.ledgerBooks.reports.pl')} · ${period.label}`}
          sections={[
            { key: 'income', title: income, rows: d.income, total: { label: total(income), amount: d.totalIncome } },
            { key: 'expenses', title: expenses, rows: d.expenses, total: { label: total(expenses), amount: d.totalExpenses } },
          ]}
          result={{ label: t('hosted.ledgerBooks.result'), amount: d.net }}
        />
      )}
    </QueryView>
  );
}

export function BalanceSheet() {
  const { t } = useLanguage();
  const { door, query, period } = useLedger();
  const report = useBalanceSheet(door, query);
  const total = (section: string) => t('hosted.ledgerBooks.totalOf', { section });
  const [assets, liabilities, equity] = [t('hosted.ledgerBooks.types.ASSET'), t('hosted.ledgerBooks.types.LIABILITY'), t('hosted.ledgerBooks.types.EQUITY')];
  return (
    <QueryView queries={[report]} data={report.data} loading={<Skeleton rows={8} />} isEmpty={(d) => d.assets.length + d.liabilities.length + d.equity.length === 0} empty={<Nothing />}>
      {(d) => (
        <SectionsTable
          from="balance_sheet"
          label={`${t('hosted.ledgerBooks.reports.bs')} · ${period.label}`}
          sections={[
            { key: 'assets', title: assets, rows: d.assets, total: { label: total(assets), amount: d.totalAssets } },
            { key: 'liabilities', title: liabilities, rows: d.liabilities, total: { label: total(liabilities), amount: d.totalLiabilities } },
            { key: 'equity', title: equity, rows: d.equity, ...(isZeroDecimal(d.earnings) ? {} : { extra: { label: t('hosted.ledgerBooks.resultForYear'), amount: d.earnings } }), total: { label: total(equity), amount: d.totalEquity } },
          ]}
        />
      )}
    </QueryView>
  );
}
