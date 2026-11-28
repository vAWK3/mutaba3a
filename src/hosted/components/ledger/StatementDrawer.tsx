import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { saveBlobAs } from '../../data/download';
import type { LedgerPeriod } from '../../data/filters';
import { useProjectDirectory } from '../../data/queries';
import { fetchFullStatement, StatementTooLargeError } from '../../data/statementExport';
import { periodRange, useCustomerBalances } from '../../data/statementQueries';
import { formatDay, todayLocalISO } from '../../format/dates';
import { formatBalance } from '../../format/ledger';
import { buildStatementCsv, statementFileName, type FullStatement, type StatementCsvLabels } from '../../format/statementCsv';
import { Drawer } from '../Drawer';
import { AlertIcon } from '../Icons';
import { useToast } from '../Toast';

/**
 * MUT-9 (ADR-354): download the client's statement as a CSV. A drawer over the ledger card (`?statement=true`): it shows
 * the period the card shows and what the file will hold (one block per currency, never summed), and Download fetches
 * every page of every currency, builds the file on this device and saves it. The range is the page's Period (D2); no
 * inputs. Signed out, the local backend answers the same route, so the code path is the same. Closing the drawer
 * mid-download cancels the requests and says nothing.
 */

const KINDS = ['CHARGE', 'CREDIT', 'PAYMENT', 'PAYMENT_REVERSAL', 'REFUND'] as const;
const METHODS = ['BANK', 'CASH'] as const;
const FORM_ID = 'hosted-statement-download';

type Failure = 'failed' | 'tooLarge';

export interface StatementDrawerProps {
  profileId: string;
  customerId: string;
  clientName: string;
  /** What the client has movements in; one block each. */
  currencies: readonly Currency[];
  period: LedgerPeriod;
  onClose: () => void;
}

export function StatementDrawer({ profileId, customerId, clientName, currencies, period, onClose }: StatementDrawerProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const projects = useProjectDirectory(profileId, customerId);
  const balances = useCustomerBalances(profileId);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const controller = useRef<AbortController | null>(null);
  // Closing the drawer (or leaving the page) cancels what is in flight, quietly.
  useEffect(() => () => controller.current?.abort(), []);

  const range = periodRange(period);
  const rangeText = range.from && range.to ? t('hosted.ledger.statement.range', { from: formatDay(range.from, language), to: formatDay(range.to, language) }) : t('hosted.ledger.periods.all');
  const balanceOf = (currency: Currency) => balances.data?.get(customerId)?.find((b) => b.currency === currency)?.balance;

  const labels = (): StatementCsvLabels => ({
    title: t('hosted.ledger.statement.csv.title'),
    period: t('hosted.ledger.statement.csv.period'),
    periodAll: t('hosted.ledger.periods.all'),
    generated: t('hosted.ledger.statement.csv.generated'),
    currency: t('hosted.ledger.statement.csv.currency'),
    cols: {
      date: t('hosted.ledger.statement.csv.cols.date'),
      type: t('hosted.ledger.statement.csv.cols.type'),
      number: t('hosted.ledger.statement.csv.cols.number'),
      matter: t('hosted.ledger.statement.csv.cols.matter'),
      details: t('hosted.ledger.statement.csv.cols.details'),
      billed: t('hosted.ledger.statement.csv.cols.billed'),
      received: t('hosted.ledger.statement.csv.cols.received'),
      balance: t('hosted.ledger.statement.csv.cols.balance'),
    },
    opening: t('hosted.ledger.statement.csv.opening'),
    total: t('hosted.ledger.statement.csv.total'),
    inCredit: t('hosted.ledger.statement.csv.inCredit'),
    installment: t('hosted.ledger.statement.csv.installment', { position: '{position}', of: '{of}' }),
    kinds: Object.fromEntries(KINDS.map((k) => [k, t(`hosted.ledger.kinds.${k}`)])) as StatementCsvLabels['kinds'],
    methods: Object.fromEntries(METHODS.map((m) => [m, t(`hosted.issue.methods.${m}`)])),
  });

  async function download() {
    if (pending) return;
    const own = new AbortController();
    controller.current = own;
    setFailure(null);
    setPending(true);
    try {
      const today = todayLocalISO();
      const sections: { currency: Currency; statement: FullStatement }[] = [];
      // One currency after another, so a client in three does not burst the API's rate limit.
      for (const currency of currencies) sections.push({ currency, statement: await fetchFullStatement(profileId, customerId, currency, range, own.signal) });
      const head = sections[0]?.statement;
      const csv = buildStatementCsv({ client: clientName, generatedOn: today, sections, labels: labels(), matterName: (id) => projects.data?.get(id)?.name });
      saveBlobAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), statementFileName(clientName, head?.from ?? null, head?.to ?? null, today));
      showToast(t('hosted.ledger.statement.done'), { tone: 'info' });
      onClose();
    } catch (error) {
      if (own.signal.aborted) return;
      setFailure(error instanceof StatementTooLargeError ? 'tooLarge' : 'failed');
    } finally {
      if (!own.signal.aborted) setPending(false);
    }
  }

  return (
    <Drawer
      title={t('hosted.ledger.statement.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} isLoading={pending} keepLabelWhileLoading disabled={projects.isLoading}>
            {t('hosted.ledger.statement.download')}
          </Button>
        </div>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void download();
        }}
      >
        {failure && (
          <div className="hp-banner hp-banner-error" role="alert">
            <AlertIcon />
            <span>{t(`hosted.ledger.statement.${failure}`)}</span>
          </div>
        )}
        <p className="hp-statement-range">
          <strong>{clientName}</strong>
          <span>{rangeText}</span>
        </p>
        <ul className="hp-statement-currencies">
          {currencies.map((currency) => {
            const balance = balanceOf(currency);
            const shown = balance === undefined ? undefined : formatBalance(balance, currency, language);
            return (
              <li key={currency}>
                <span className="hp-chip">{currency}</span>
                {shown && <bdi className={shown.inCredit ? 'hp-ledger-credit' : undefined}>{shown.inCredit ? t('hosted.ledger.inCredit', { amount: shown.text }) : shown.text}</bdi>}
              </li>
            );
          })}
        </ul>
      </form>
    </Drawer>
  );
}
