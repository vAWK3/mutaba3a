import { useT } from '../../../../lib/i18n';
import { BrandMark } from '../../../../components/brand/BrandMark';
import { SAMPLE_INVOICE } from '../../sampleData';
import { useMockFormat } from './useMockFormat';

const LOGO_SIZE = 36;

/** A tax invoice as it is issued: the business's logo, the client, one line, the VAT and the total, in three languages. */
export function InvoiceDocMock() {
  const t = useT();
  const { money, date } = useMockFormat();
  const { currency } = SAMPLE_INVOICE;
  const label = `${t('landing.mock.invoice.kind')} ${SAMPLE_INVOICE.number}`;

  return (
    <div className="landing-mock landing-mock--doc" role="img" aria-label={label}>
      <div className="landing-doc-top">
        <span className="landing-doc-logo" aria-hidden="true">
          <BrandMark size={LOGO_SIZE} />
        </span>
        <div className="landing-doc-id">
          <span className="landing-doc-kind">{t('landing.mock.invoice.kind')}</span>
          <bdi className="landing-doc-number">{SAMPLE_INVOICE.number}</bdi>
        </div>
      </div>
      <div className="landing-doc-meta">
        <div>
          <span className="landing-mock-label">{t('landing.mock.invoice.to')}</span>
          <span>{t(SAMPLE_INVOICE.clientKey)}</span>
        </div>
        <div>
          <span className="landing-mock-label">{t('landing.mock.invoice.issued')}</span>
          <span>{date(SAMPLE_INVOICE.issued)}</span>
        </div>
        <div>
          <span className="landing-mock-label">{t('landing.mock.invoice.due')}</span>
          <span>{date(SAMPLE_INVOICE.due)}</span>
        </div>
      </div>
      <div className="landing-doc-line">
        <span>{t(SAMPLE_INVOICE.lineKey)}</span>
        <bdi>{money(SAMPLE_INVOICE.netMinor, currency)}</bdi>
      </div>
      <div className="landing-doc-sum">
        <div>
          <span>{t('landing.mock.invoice.beforeVat')}</span>
          <bdi>{money(SAMPLE_INVOICE.netMinor, currency)}</bdi>
        </div>
        <div>
          <span>{t('landing.mock.invoice.vat')}</span>
          <bdi>{money(SAMPLE_INVOICE.vatMinor, currency)}</bdi>
        </div>
        <div className="landing-doc-total">
          <span>{t('landing.mock.invoice.total')}</span>
          <bdi>{money(SAMPLE_INVOICE.totalMinor, currency)}</bdi>
        </div>
      </div>
      <div className="landing-doc-langs" aria-hidden="true">
        <span lang="ar">العربية</span>
        <span lang="he">עברית</span>
        <span lang="en">English</span>
      </div>
    </div>
  );
}
