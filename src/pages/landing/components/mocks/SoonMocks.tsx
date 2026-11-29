import { useT } from '../../../../lib/i18n';
import {
  SAMPLE_BILLS,
  SAMPLE_CLIENT_STATEMENT,
  SAMPLE_IMPORT_LINES,
  SAMPLE_STATEMENT_PERIOD,
} from '../../sampleData';
import { useMockFormat } from './useMockFormat';

const ICON_PROPS = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' } as const;

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...ICON_PROPS}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...ICON_PROPS}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...ICON_PROPS}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
    </svg>
  );
}

/** Supplier bills: what is owed to suppliers, one late and one due soon, each with Record payment. */
export function BillsMock() {
  const t = useT();
  const { money } = useMockFormat();
  const title = t('landing.mock.bills.title');

  return (
    <div className="landing-mock landing-mock--mini" role="img" aria-label={title}>
      <div className="landing-mock-section-title">{title}</div>
      <ul className="landing-mock-rows">
        {SAMPLE_BILLS.map((bill) => (
          <li key={bill.id} className="landing-bill-row">
            <span className="landing-bill-name">{t(bill.nameKey)}</span>
            <span className="landing-mock-money">{money(bill.amountMinor, bill.currency)}</span>
            <span className={`landing-chip landing-chip--${bill.status}`}>{t(bill.statusKey)}</span>
            <span className="landing-bill-action">{t('transactions.partialPayment.recordPayment')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A card statement read into entries, each line ticked, then added in one go. */
export function StatementImportMock() {
  const t = useT();
  const { money, date } = useMockFormat();
  const title = t('landing.mock.import.title', { from: date(SAMPLE_STATEMENT_PERIOD.from), to: date(SAMPLE_STATEMENT_PERIOD.to) });

  return (
    <div className="landing-mock landing-mock--mini" role="img" aria-label={title}>
      <div className="landing-mock-section-title">{title}</div>
      <ul className="landing-mock-rows">
        {SAMPLE_IMPORT_LINES.map((line) => (
          <li key={line.id} className="landing-import-row">
            <span className="landing-import-box" aria-hidden="true">
              <CheckIcon />
            </span>
            <span className="landing-mock-date">{date(line.date)}</span>
            <span className="landing-mock-what">{t(line.nameKey)}</span>
            <span className="landing-mock-money">{money(line.amountMinor, line.currency)}</span>
          </li>
        ))}
      </ul>
      <div className="landing-mock-actions">
        <span className="landing-mock-button landing-mock-button--small">{t('landing.mock.import.add')}</span>
      </div>
    </div>
  );
}

/** A client's statement with its running balance, and the three ways it leaves: PDF, CSV, a live link. */
export function ClientStatementMock() {
  const t = useT();
  const { money, date } = useMockFormat();
  const title = t('landing.mock.clientStatement.title', { client: t('landing.sample.clientName') });

  return (
    <div className="landing-mock landing-mock--mini" role="img" aria-label={title}>
      <div className="landing-mock-section-title">{title}</div>
      <ul className="landing-mock-rows">
        {SAMPLE_CLIENT_STATEMENT.map((row) => (
          <li key={row.id} className="landing-statement-row">
            <span className="landing-mock-date">{date(row.date)}</span>
            <span className="landing-mock-what">{t(row.nameKey)}</span>
            <span className="landing-mock-money">{money(row.deltaMinor, row.currency)}</span>
            <span className="landing-statement-balance">{money(row.balanceMinor, row.currency)}</span>
          </li>
        ))}
      </ul>
      <div className="landing-statement-outs">
        <span className="landing-chip landing-chip--neutral">
          <FileIcon />
          {t('landing.mock.clientStatement.pdf')}
        </span>
        <span className="landing-chip landing-chip--neutral">
          <FileIcon />
          {t('landing.mock.clientStatement.csv')}
        </span>
        <span className="landing-chip landing-chip--info">
          <LinkIcon />
          {t('landing.mock.clientStatement.link')}
        </span>
      </div>
    </div>
  );
}
