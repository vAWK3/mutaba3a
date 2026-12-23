import { useEffect, useState } from 'react';
import { BackIcon } from '../../../components/icons/generated';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { formatDay } from '../../../lib/dates';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, LedgerEntry } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { Drawer } from '../../components/Drawer';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { useAccountCard, useLedgerAccounts, useLedgerEntry, useReverseEntry } from '../../data/ledgerQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatInstantTime, todayInZone } from '../../format/dates';
import { useLedger } from './ledgerContext';
import { accountName, kindKey, nameIn } from './ledgerRules';
import { ledgerErrorText } from './ledgerErrors';
import { Balance, Side } from './parts';
import { useAccountSteps } from './useAccountSteps';

/**
 * The drill, in one drawer (ux-refined.md §1): an account's card, then the journal entry behind a line. The back arrow, Escape
 * and the browser's Back each go up one level; ✕ closes it all.
 */
export function LedgerDrawer({ onUp, onClose }: { onUp: () => void; onClose: () => void }) {
  const { t, language } = useLanguage();
  const { door, search } = useLedger();
  const nested = search.gl !== undefined && search.account !== undefined;
  const entry = useLedgerEntry(door, search.gl);
  const accounts = useLedgerAccounts(door);
  const account = accounts.data?.items.find((a) => a.id === search.account);
  useAccountSteps(search.gl === undefined);

  // The frame closes on Escape; one level down it only steps back, so this hears it first.
  useEffect(() => {
    if (!nested) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (event.target as HTMLElement).closest?.('.hp-confirm')) return;
      event.stopPropagation();
      onUp();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [nested, onUp]);

  const title = search.gl
    ? t('hosted.ledgerBooks.entryTitle', { n: entry.data ? String(entry.data.number) : '' }).trim()
    : account
      ? `${account.code} · ${accountName(account, language)}`
      : t('hosted.ledgerBooks.card');
  return (
    <Drawer title={title} size="document" onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-gl-pane" key={search.gl ?? search.account} data-depth={nested ? 'entry' : 'card'}>
        {nested && (
          <button type="button" className="hp-link-button hp-gl-up" onClick={onUp}>
            <BackIcon size={16} />
            {account ? accountName(account, language) : t('hosted.ledgerBooks.card')}
          </button>
        )}
        {search.gl ? <EntryPane id={search.gl} /> : <CardPane accountId={search.account!} archived={Boolean(account?.archivedAt)} />}
      </div>
    </Drawer>
  );
}

function CardPane({ accountId, archived }: { accountId: string; archived: boolean }) {
  const { t, language } = useLanguage();
  const { door, query, period, currency, setSearch } = useLedger();
  const { lines, head } = useAccountCard(door, accountId, query);
  // The cash basis is worked out from the records: its lines have no journal entry to open.
  const drills = query.basis !== 'cash';
  return (
    <QueryView queries={[head, lines]} data={head.data && lines.data ? { head: head.data, rows: lines.data } : undefined} loading={<Skeleton rows={6} />}>
      {({ head: card, rows }) => (
        <>
          <p className="hp-gl-pane-line">
            {card.account.code === null && <strong>{nameIn(card.account.names, language)} · </strong>}
            {period.label}
            {archived && (
              <>
                {' '}
                <Badge>{t('hosted.ledgerBooks.archived')}</Badge>
              </>
            )}
          </p>
          <div className="table-wrapper hp-table-wrapper hp-gl-scroll">
            <table className="table hp-gl-table" aria-label={`${t('hosted.ledgerBooks.card')} · ${period.label}`}>
              <thead>
                <tr>
                  {(['date', 'number', 'memo'] as const).map((k) => (
                    <th key={k} scope="col">
                      {t(`hosted.ledgerBooks.${k}`)}
                    </th>
                  ))}
                  {(['debit', 'credit', 'balance'] as const).map((k) => (
                    <th key={k} scope="col" className="hp-num">
                      {t(`hosted.ledgerBooks.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="hp-gl-subtotal">
                  <th scope="row" colSpan={5}>
                    {t('hosted.ledgerBooks.opening')}
                  </th>
                  <td className="hp-num">
                    <Balance value={card.opening} currency={currency} />
                  </td>
                </tr>
                {rows.map((r, i) => {
                  const open = () => {
                    trackLedger('ledger_drilled', { from: 'account_card', to: 'entry' });
                    setSearch({ gl: r.entryId }, 'push');
                  };
                  const what = r.memo ?? (r.source ? t(`hosted.ledgerBooks.sources.${r.source.type}`) : '');
                  return (
                    <tr key={`${r.entryId}:${i}`} className={drills ? 'clickable' : undefined} onClick={drills ? open : undefined}>
                      <td>
                        <bdi>{formatDay(r.date, language)}</bdi>
                      </td>
                      <td className="hp-gl-code">
                        {drills ? (
                          <button type="button" className="row-link press" aria-label={t('hosted.ledgerBooks.entryTitle', { n: String(r.number) })} onClick={(event) => (event.stopPropagation(), open())}>
                            <bdi>{r.number}</bdi>
                          </button>
                        ) : (
                          <bdi>{r.number}</bdi>
                        )}
                      </td>
                      <td>
                        <bdi dir="auto">{what}</bdi>
                      </td>
                      <td className="hp-num">
                        <Side value={r.debit} currency={currency} />
                      </td>
                      <td className="hp-num">
                        <Side value={r.credit} currency={currency} />
                      </td>
                      <td className="hp-num">
                        <Balance value={r.balance} currency={currency} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={5}>
                    {t('hosted.ledgerBooks.closing')}
                  </th>
                  <td className="hp-num">
                    <Balance value={card.closing} currency={currency} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {lines.hasNextPage && (
            <Button variant="secondary" size="sm" onClick={() => void lines.fetchNextPage()} disabled={lines.isFetchingNextPage}>
              {t(lines.isFetchingNextPage ? 'hosted.clientBooks.table.loading' : 'hosted.clientBooks.table.loadMore')}
            </Button>
          )}
        </>
      )}
    </QueryView>
  );
}

function EntryPane({ id }: { id: string }) {
  const { door } = useLedger();
  const entry = useLedgerEntry(door, id);
  return (
    <QueryView queries={[entry]} data={entry.data} loading={<Skeleton rows={5} />}>
      {(e) => <EntryBody entry={e} />}
    </QueryView>
  );
}

function EntryBody({ entry }: { entry: LedgerEntry }) {
  const { t, language } = useLanguage();
  const { door, currency, setSearch, writes, openSource } = useLedger();
  const accounts = useLedgerAccounts(door).data?.items ?? [];
  const reversed = useLedgerEntry(door, entry.reversedById ?? undefined).data;
  const original = useLedgerEntry(door, entry.reversalOfId ?? undefined).data;
  const open = entry.source ? openSource(entry.source) : null;
  const sourceName = entry.source ? t(`hosted.ledgerBooks.sources.${entry.source.type}`) : null;
  const stale = entry.lines.find((l) => l.rateSource === 'stale');
  const other = (target: LedgerEntry | undefined, key: string) =>
    target && (
      <button type="button" className="hp-link-button" onClick={() => setSearch({ gl: target.id })}>
        {t(key, { n: String(target.number) })}
      </button>
    );
  return (
    <>
      <dl className="hp-gl-facts">
        <dt>{t('hosted.ledgerBooks.date')}</dt>
        <dd>
          <bdi>{formatDay(entry.entryDate, language)}</bdi>
        </dd>
        <dt>{t('hosted.ledgerBooks.kind')}</dt>
        <dd>
          {t(kindKey(entry.kind))} {other(reversed, 'hosted.ledgerBooks.reversedBy')} {other(original, 'hosted.ledgerBooks.reverses')}
        </dd>
        {sourceName && entry.source?.type !== 'year_close' && (
          <>
            <dt>{t('hosted.ledgerBooks.source')}</dt>
            <dd>
              {open ? (
                <button type="button" className="hp-link-button" onClick={() => (trackLedger('ledger_drilled', { from: 'entry', to: 'source' }), open())} data-testid="ledger-source">
                  {sourceName}
                </button>
              ) : (
                sourceName
              )}
            </dd>
          </>
        )}
        {entry.memo && (
          <>
            <dt>{t('hosted.ledgerBooks.memo')}</dt>
            <dd>
              <bdi dir="auto">{entry.memo}</bdi>
            </dd>
          </>
        )}
        <dt>{t('hosted.ledgerBooks.postedAt')}</dt>
        <dd>
          <bdi>
            {formatInstantTime(entry.postedAt, language)}
          </bdi>
        </dd>
      </dl>
      {stale?.rateDate && <p className="hp-banner hp-banner-warning">{t('hosted.ledgerBooks.staleRate', { date: formatDay(stale.rateDate, language) })}</p>}
      <div className="table-wrapper hp-table-wrapper">
        <table className="table hp-gl-table" aria-label={t('hosted.ledgerBooks.entryTitle', { n: String(entry.number) })}>
          <thead>
            <tr>
              <th scope="col">{t('hosted.ledgerBooks.account')}</th>
              {(['debit', 'credit'] as const).map((k) => (
                <th key={k} scope="col" className="hp-num">
                  {t(`hosted.ledgerBooks.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entry.lines.map((l) => {
              const account = accounts.find((a) => a.id === l.accountId);
              return (
                <tr key={l.lineNo}>
                  <th scope="row" className="hp-gl-account">
                    {account && (
                      <button type="button" className="hp-link-button" onClick={() => setSearch({ account: l.accountId, gl: undefined }, 'push')}>
                        <bdi>{account.code}</bdi> · <bdi dir="auto">{accountName(account, language)}</bdi>
                      </button>
                    )}
                    {l.memo && (
                      <span className="hp-gl-second">
                        <bdi dir="auto">{l.memo}</bdi>
                      </span>
                    )}
                    {l.originalCurrency !== currency && (
                      <span className="hp-gl-second">
                        <DecimalAmount value={l.originalAmount} currency={l.originalCurrency as Currency} /> × <bdi>{l.rate.replace(/0+$/, '').replace(/\.$/, '')}</bdi>
                      </span>
                    )}
                  </th>
                  <td className="hp-num">
                    <Side value={l.debit} currency={currency} />
                  </td>
                  <td className="hp-num">
                    <Side value={l.credit} currency={currency} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {writes && entry.kind === 'MANUAL' && !entry.reversedById && <Reverse entry={entry} />}
    </>
  );
}

/** Only a hand-written entry: a record's own entry follows the record. */
function Reverse({ entry }: { entry: LedgerEntry }) {
  const { t, language } = useLanguage();
  const { door, currency, setSearch } = useLedger();
  const showToast = useToast();
  const [asking, setAsking] = useState(false);
  const attempt = useAttemptKey();
  const reverse = useReverseEntry(door);
  if (!asking) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setAsking(true)} data-testid="ledger-reverse">
        {t('hosted.ledgerBooks.reverse')}
      </Button>
    );
  }
  return (
    <InPlaceConfirm
      message={
        <>
          {t('hosted.ledgerBooks.reverseConfirm', { n: String(entry.number), date: formatDay(todayInZone('Asia/Jerusalem'), language) })} <DecimalAmount value={entry.total} currency={currency} />
        </>
      }
      cancelLabel={t('common.cancel')}
      confirmLabel={t('hosted.ledgerBooks.reverse')}
      busy={reverse.isPending}
      cancelWhileBusy={false}
      onCancel={() => setAsking(false)}
      onConfirm={() =>
        reverse.mutate(
          { id: entry.id, key: attempt.keyFor(entry.id) },
          {
            onSuccess: (made) => {
              attempt.succeeded();
              setSearch({ gl: made.id });
            },
            onError: (error) => showToast(ledgerErrorText(error, t, language), { tone: 'error' }),
          },
        )
      }
    />
  );
}
