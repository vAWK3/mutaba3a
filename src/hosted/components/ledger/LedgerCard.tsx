import { Fragment } from 'react';
import { Link } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { useSavedFlashRows } from '../../../lib/useSavedFlash';
import type { Currency, StatementLine } from '../../api/client';
import { LEDGER_PERIODS, type LedgerPeriod } from '../../data/filters';
import { useCustomerStatement } from '../../data/statementQueries';
import { formatDecimal, isZeroDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { formatBalance, formatMonth } from '../../format/ledger';
import { QueryView, Skeleton } from '../QueryView';
import { Scene } from '../Scene';
import { bankNameOfCode } from '../cheques/chequeForm';
import { returnFactsText } from '../cheques/returnFacts';
import { isolate } from '../../../lib/utils';

/**
 * MUT-664: the client's ledger card (כרטסת), layout A. Newest first (D14), 50 lines a page with "Show earlier"; one
 * card per currency, never summed; a month row carries the balance at that month's end; a balance below zero reads
 * "Client in credit" (D15). Documents never move the balance: they are tags beside the line, and "due" says what is
 * still to issue. Read-only for everyone; a row opens its entry, a tag its document.
 */

export interface LedgerCardProps {
  profileId: string;
  customerId: string;
  currencies: readonly Currency[];
  currency: Currency | undefined;
  period: LedgerPeriod;
  writable: boolean;
  onChange: (next: { currency?: Currency; period?: LedgerPeriod }) => void;
  /** What a row opens (record a payment, re-date), or null where nothing can be done here: the row is then plain text. */
  openLine: (line: StatementLine) => (() => void) | null;
  /** MUT-9: opens the statement download; without it the card has no "Statement" button (ADR-355 point 9: the one entry point for CSV and PDF). */
  onExport?: () => void;
  /** MUT-412: money received earlier and not yet applied, for a currency: the pill "{amount} not yet applied · Apply" (the oldest, "+n" for more). Null = none. */
  loose?: (currency: Currency) => { amount: string; more: number; onApply: () => void } | null;
}

export function LedgerCard({ profileId, customerId, currencies, currency, period, writable, onChange, openLine, onExport, loose }: LedgerCardProps) {
  const { t, language } = useLanguage();
  const active = currency && currencies.includes(currency) ? currency : currencies[0];
  const statement = useCustomerStatement(profileId, customerId, active, period);
  // MUT-1025: a payment just recorded for several entries tints its own line (flash kind 'owed').
  const paymentIds = (statement.data?.lines ?? []).flatMap((line) => (line.kind === 'PAYMENT' ? [line.paymentId] : []));
  const flashed = useSavedFlashRows('hosted-ledger', paymentIds, { isLoading: statement.isLoading, isFetching: statement.isFetching });
  if (!active) return <LedgerEmpty title={t('hosted.ledger.empty.title')} />;

  const balance = (value: string) => {
    const b = formatBalance(value, active, language);
    return b.inCredit ? (
      <bdi className="hp-ledger-credit" data-testid="ledger-in-credit">
        {t('hosted.ledger.inCredit', { amount: b.text })}
      </bdi>
    ) : (
      <bdi>{b.text}</bdi>
    );
  };
  const pill = writable && loose ? loose(active) : null;
  const money = (value: string) => (isZeroDecimal(value) ? '' : <bdi>{formatDecimal(value, active, language)}</bdi>);

  return (
    <section className="hp-ledger" aria-label={t('hosted.ledger.title')} data-testid="ledger-card">
      <div className="hp-ledger-controls">
        {currencies.length > 1 && (
          <SegmentedTabs<Currency> className="hp-tabs" options={currencies.map((c) => ({ value: c, label: c }))} value={active} onChange={(next) => onChange({ currency: next, period })} />
        )}
        <label className="hp-ledger-period">
          <span>{t('hosted.ledger.period')}</span>
          <select value={period} onChange={(e) => onChange({ currency: active, period: e.target.value as LedgerPeriod })} data-testid="ledger-period">
            {LEDGER_PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`hosted.ledger.periods.${p}`)}
              </option>
            ))}
          </select>
        </label>
        {!writable && <span className="hp-chip">{t('hosted.ledger.viewOnly')}</span>}
        {pill && (
          <span className="hp-ledger-loose" data-testid="ledger-loose">
            <span className="hp-chip">
              <bdi>{pill.more > 0 ? t('hosted.settleClient.loose.more', { amount: formatDecimal(pill.amount, active, language), count: String(pill.more) }) : t('hosted.settleClient.loose.pill', { amount: formatDecimal(pill.amount, active, language) })}</bdi>
            </span>
            <button type="button" className="hp-link" onClick={pill.onApply} data-testid="ledger-loose-apply">
              {t('hosted.settleClient.loose.action')}
            </button>
          </span>
        )}
        {onExport && (
          <Button variant="secondary" size="sm" className="hp-ledger-export" onClick={onExport} data-testid="ledger-export">
            {t('hosted.ledger.statement.button')}
          </Button>
        )}
      </div>
      <QueryView queries={[statement]} data={statement.data} loading={<Skeleton />}>
        {({ head, lines }) =>
          lines.length === 0 ? (
            <LedgerEmpty title={t('hosted.ledger.empty.title')} />
          ) : (
            <>
              <p className="hp-ledger-closing" data-testid="ledger-closing">
                <span>{t('hosted.ledger.closing')}</span> <strong>{balance(head.closingBalance)}</strong>
              </p>
              <table className="hp-issued-table hp-ledger-table">
                <thead>
                  <tr>
                    <th scope="col">{t('hosted.ledger.cols.date')}</th>
                    <th scope="col">{t('hosted.ledger.cols.movement')}</th>
                    <th scope="col">{t('hosted.ledger.cols.document')}</th>
                    <th scope="col" className="hp-num">
                      {t('hosted.ledger.cols.debit')}
                    </th>
                    <th scope="col" className="hp-num">
                      {t('hosted.ledger.cols.credit')}
                    </th>
                    <th scope="col" className="hp-num">
                      {t('hosted.ledger.cols.balance')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, i) => (
                    <Fragment key={line.id}>
                      {(i === 0 || lines[i - 1]!.date.slice(0, 7) !== line.date.slice(0, 7)) && (
                        <tr className="hp-ledger-month">
                          <th scope="rowgroup" colSpan={5}>
                            {formatMonth(line.date, language)}
                          </th>
                          <td className="hp-num">{balance(line.runningBalance)}</td>
                        </tr>
                      )}
                      <tr className={line.kind === 'PAYMENT' && flashed(line.paymentId) ? 'hp-ledger-row row-flash' : 'hp-ledger-row'} data-testid="ledger-line">
                        <td>{formatDay(line.date, language)}</td>
                        <td>{rowAction(openLine(line), movement(t, line, language))}</td>
                        <td>
                          <span className="hp-ledger-tags">
                            {line.documents.flatMap((d) => (d.fromQuote ? [d.fromQuote] : [])).map((q) => (
                              // MUT-1975 (N2): an advance or the remainder names its quote, so the card reads quote → advances → remainder.
                              <Link key={`quote-${q.id}`} className="hp-chip hp-chip-quote" to={`/p/${profileId}/documents/issued/${q.id}`} data-testid="ledger-from-quote">
                                {t('hosted.issue.quote.fromQuote', { number: q.number })}
                                {q.percent ? ` · ${q.percent}%` : ''}
                              </Link>
                            ))}
                            {line.documents.map((d) =>
                              d.id ? (
                                <Link key={`${d.docType}-${d.number}`} className="hp-chip" to={`/p/${profileId}/documents/issued/${d.id}`}>
                                  {t(`hosted.issue.types.${d.docType}`)} {d.number}
                                </Link>
                              ) : (
                                <span key={`${d.docType}-${d.number}`} className="hp-chip">
                                  {t(`hosted.issue.types.${d.docType}`)} {d.number}
                                </span>
                              ),
                            )}
                            {line.due && (
                              <span className="hp-chip hp-chip-due" data-testid="ledger-due">
                                {t(`hosted.ledger.due.${line.due}`)}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="hp-num">{money(line.debit)}</td>
                        <td className="hp-num">{money(line.credit)}</td>
                        <td className="hp-num">{balance(line.runningBalance)}</td>
                      </tr>
                    </Fragment>
                  ))}
                  {!statement.hasNextPage && (head.from !== null || !isZeroDecimal(head.openingBalance)) && (
                    <tr className="hp-ledger-month">
                      <th scope="row" colSpan={5}>
                        {t('hosted.ledger.opening')}
                      </th>
                      <td className="hp-num">{balance(head.openingBalance)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              {statement.hasNextPage && (
                <Button variant="secondary" onClick={() => void statement.fetchNextPage()} disabled={statement.isFetchingNextPage} data-testid="ledger-earlier">
                  {t('hosted.ledger.showEarlier')}
                </Button>
              )}
            </>
          )
        }
      </QueryView>
    </section>
  );
}

function rowAction(open: (() => void) | null, label: string) {
  return open ? (
    <button type="button" className="hp-link" onClick={open}>
      {label}
    </button>
  ) : (
    label
  );
}

function movement(t: (key: string, vars?: Record<string, string>) => string, line: StatementLine, language: Language): string {
  const number = line.number ? ` ${line.number}` : '';
  // MUT-1825: a payment reversed because its cheque bounced is its own line: "Cheque bounced", not "Payment reversed".
  if (line.kind === 'PAYMENT_REVERSAL' && line.reasonCode === 'CHEQUE_BOUNCED') {
    // MUT-1830: the line names the cheque: its number and bank ("Cheque bounced 004811 · Bank Leumi").
    const { cheque } = line;
    if (!cheque) return `${t('hosted.cheques.bounced')}${number}`;
    const bank = cheque.bankName ?? bankNameOfCode(cheque.bankCode, language) ?? cheque.bankCode;
    const facts = returnFactsText(cheque, language, (amount) => t('hosted.cheques.bounce.feeShown', { amount }));
    return `${t('hosted.cheques.bounced')} ${isolate(cheque.number)} · ${bank}${facts ? ` · ${facts}` : ''}`;
  }
  return `${t(`hosted.ledger.kinds.${line.kind}`)}${number}`;
}

/** MUT-774: a client with no movements: the `ledger-empty` scene above the line (the empty states' drop-in). */
function LedgerEmpty({ title }: { title: string }) {
  return (
    <div className="hp-empty hp-ledger-empty" data-testid="ledger-empty">
      <Scene name="ledger-empty" size={160} motion="drop-in" />
      <h2>{title}</h2>
    </div>
  );
}

