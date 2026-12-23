import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import type { Range } from '../../data/reports';
import { useWithholdingSummary } from '../../data/withholdingQueries';
import { formatDecimal } from '../../format/DecimalAmount';

/**
 * MUT-1322 (ADR-705): Reports' withholding tax per client over the period, for the annual return. One row per client and
 * currency (never summed across currencies). Shown only when something was withheld. Reuses the income split's card.
 */
export function WithholdingCard({ profileId, range }: { profileId: string; range: Range }) {
  const { t, language } = useLanguage();
  const query = useWithholdingSummary(profileId, range, true);
  const rows = query.data?.rows ?? [];
  if (rows.length === 0) return null;
  const money = (value: string, currency: string) => <bdi className="hp-num">{formatDecimal(value, currency as Currency, language)}</bdi>;
  return (
    <section className="hp-report-section hp-split" aria-labelledby="hp-withholding-title" data-testid="withholding-report">
      <h2 id="hp-withholding-title">{t('hosted.withholding.report.title')}</h2>
      <div className="hp-split-grid">
        <dl className="hp-split-currency">
          {rows.map((r) => (
            <div key={`${r.customerId ?? ''}-${r.currency}`} data-testid="withholding-row">
              <dt>{r.customerName ?? t('hosted.withholding.report.noClient')}</dt>
              <dd>{money(r.withheld, r.currency)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
