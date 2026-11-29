import { useT } from '../../../../lib/i18n';
import { SAMPLE_RECEIPT } from '../../sampleData';
import { useMockFormat } from './useMockFormat';

function CheckIcon() {
  return (
    <svg className="landing-mock-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** A receipt as reading fills it in: each field is ticked once read, and the person checks them before saving. */
export function ReceiptScanMock() {
  const t = useT();
  const { money, date } = useMockFormat();
  const fields = [
    ['landing.mock.receipt.vendor', t(SAMPLE_RECEIPT.vendorKey)],
    ['landing.mock.receipt.date', date(SAMPLE_RECEIPT.date)],
    ['landing.mock.receipt.amount', money(SAMPLE_RECEIPT.amountMinor, SAMPLE_RECEIPT.currency)],
    ['landing.mock.receipt.currency', SAMPLE_RECEIPT.currency],
  ] as const;

  return (
    <div className="landing-mock landing-mock--scan" role="img" aria-label={t('landing.mock.receipt.title')}>
      <div className="landing-mock-header landing-mock-header--split">
        <span className="landing-mock-title">{t('landing.mock.receipt.title')}</span>
        <span className="landing-chip landing-chip--info">{t('landing.mock.receipt.chip')}</span>
      </div>
      <div className="landing-scan-body">
        <div className="landing-scan-thumb" aria-hidden="true">
          <span />
          <span />
          <span />
          <span className="landing-scan-thumb-short" />
          <span className="landing-scan-thumb-total" />
        </div>
        <div className="landing-scan-fields">
          {fields.map(([labelKey, value]) => (
            <div key={labelKey} className="landing-scan-field">
              <span className="landing-mock-label">{t(labelKey)}</span>
              <span className="landing-scan-value">
                <bdi>{value}</bdi>
                <CheckIcon />
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="landing-mock-actions">
        <span className="landing-mock-button">{t('landing.mock.receipt.save')}</span>
      </div>
    </div>
  );
}
