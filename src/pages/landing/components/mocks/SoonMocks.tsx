import { useT } from '../../../../lib/i18n';
import { SAMPLE_IMPORT_LINES, SAMPLE_STATEMENT_PERIOD } from '../../sampleData';
import { useMockFormat } from './useMockFormat';

const ICON_PROPS = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' } as const;

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...ICON_PROPS}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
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
