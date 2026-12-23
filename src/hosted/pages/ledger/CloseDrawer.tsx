import { useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { formatDay } from '../../../lib/dates';
import { ApiError } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { Drawer } from '../../components/Drawer';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useCloseYear, useLedgerYears, useProfitAndLoss, useReopenYear } from '../../data/ledgerQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatMonth } from '../../format/ledger';
import { useLedger } from './ledgerContext';
import { ledgerErrorText } from './ledgerErrors';
import { openMonths } from './ledgerRules';

/** The books' years: the next to close, and those closed. Months close where they always have; a year needs all twelve. */
export function CloseDrawer({ onClose }: { onClose: () => void }) {
  const { t, language } = useLanguage();
  const { door, writes, setSearch } = useLedger();
  const years = useLedgerYears(door);
  return (
    <Drawer title={t('hosted.ledgerBooks.close')} size="document" onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[years]} data={years.data} loading={<Skeleton rows={3} />} isEmpty={(d) => d.next === null && d.items.length === 0} empty={<p className="hp-muted">{t('hosted.ledgerBooks.noYears')}</p>}>
        {({ items, next, closedThrough }) => {
          const latest = Math.max(...items.map((y) => y.year));
          return (
            <ul className="hp-gl-years">
              {next !== null && <NextYear key={next} year={next} open={openMonths(next, closedThrough)} />}
              {[...items]
                .sort((a, b) => b.year - a.year)
                .map((y) => (
                  <li key={y.year} data-testid={`year-${y.year}`}>
                    <h3>
                      <bdi>{y.year}</bdi>
                    </h3>
                    <p>{t('hosted.ledgerBooks.closedOn', { date: formatDay(y.closedAt.slice(0, 10), language) })}</p>
                    {y.closingEntryId && (
                      <button type="button" className="hp-link-button" onClick={() => setSearch({ ledger: undefined, gl: y.closingEntryId as string }, 'push')}>
                        {t('hosted.ledgerBooks.kinds.YEAR_CLOSE')}
                      </button>
                    )}
                    {writes && y.year === latest && <Reopen year={y.year} />}
                  </li>
                ))}
            </ul>
          );
        }}
      </QueryView>
    </Drawer>
  );
}

function NextYear({ year, open }: { year: number; open: string[] }) {
  const { t, language } = useLanguage();
  const { door, writes, currency } = useLedger();
  const [asking, setAsking] = useState(false);
  const close = useCloseYear(door);
  const result = useProfitAndLoss(door, { from: `${year}-01-01`, to: `${year}-12-31` }).data;
  const months = new Intl.ListFormat(getLocale(language), { type: 'conjunction' }).format(open.map((m) => formatMonth(m, language)));
  return (
    <li data-testid={`year-${year}`}>
      <h3>
        <bdi>{year}</bdi>
      </h3>
      {open.length > 0 && <p>{t('hosted.ledgerBooks.openMonths', { months })}</p>}
      {close.isError && (
        <p className="hp-field-error" role="alert">
          {ledgerErrorText(close.error, t, language)}
        </p>
      )}
      {writes &&
        open.length === 0 &&
        (asking && result ? (
          <InPlaceConfirm
            variant="primary"
            message={
              <>
                <DecimalAmount value={result.net} currency={currency} /> {t('hosted.ledgerBooks.toRetained')}
              </>
            }
            cancelLabel={t('common.cancel')}
            confirmLabel={t('hosted.ledgerBooks.closeYear', { y: String(year) })}
            busy={close.isPending}
            cancelWhileBusy={false}
            onCancel={() => setAsking(false)}
            onConfirm={() => close.mutate(year, { onSuccess: () => trackLedger('ledger_year_closed'), onError: () => setAsking(false) })}
          />
        ) : (
          <Button variant="secondary" size="sm" disabled={!result} onClick={() => setAsking(true)} data-testid="ledger-close-year">
            {t('hosted.ledgerBooks.closeYear', { y: String(year) })}
          </Button>
        ))}
    </li>
  );
}

function Reopen({ year }: { year: number }) {
  const { t, language } = useLanguage();
  const { door } = useLedger();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const reopen = useReopenYear(door);
  if (!asking) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setAsking(true)} data-testid="ledger-reopen-year">
        {t('hosted.ledgerBooks.reopen')}
      </Button>
    );
  }
  return (
    <form
      className="hp-gl-reopen"
      onSubmit={(event) => {
        event.preventDefault();
        if (reason.trim()) reopen.mutate({ year, reason: reason.trim() });
      }}
    >
      <div className="hp-field">
        <label htmlFor={id}>{t('hosted.ledgerBooks.reason')}</label>
        {/* The person pressed Reopen: the reason is what comes next. */}
        <input id={id} className="input" dir="auto" autoFocus maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} />
        {reopen.isError && (
          <p className="hp-field-error" role="alert">
            {reopen.error instanceof ApiError && reopen.error.code === 'PERIOD_CLOSED' ? ledgerErrorText(reopen.error, t, language) : t('hosted.ledgerBooks.errors.failed')}
          </p>
        )}
      </div>
      <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
        {t('common.cancel')}
      </Button>
      <Button type="submit" size="sm" disabled={!reason.trim()} isLoading={reopen.isPending}>
        {t('hosted.ledgerBooks.reopen')}
      </Button>
    </form>
  );
}
