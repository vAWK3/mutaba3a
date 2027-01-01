import { useEffect, useRef } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency } from '../../api/client';
import type { Range } from '../../data/reports';
import { useWithholdingSummary } from '../../data/withholdingQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';

/** Home's line opens Reports at this card. */
export const WITHHOLDING_ANCHOR = 'withholding';

/**
 * MUT-1322 (ADR-705), MUT-2763 (wireframe C): what clients withheld at source over the period, for the annual return. A
 * total per currency on top (never summed across currencies), then one row per client and currency that opens to the
 * payments behind it. Shown only when something was withheld. Reuses the income split's card.
 */
export function WithholdingCard({ profileId, range }: { profileId: string; range: Range }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  // Only Arabic counts zero by a form of its own.
  const payments = (count: number) => (count === 0 ? t('hosted.withholding.report.payments.zero') : tp('hosted.withholding.report.payments', count));
  const query = useWithholdingSummary(profileId, range, true);
  const rows = query.data?.rows ?? [];
  const section = useRef<HTMLElement>(null);
  const shown = rows.length > 0;
  // The card arrives after the page, so the browser's own jump to the anchor has found nothing.
  useEffect(() => {
    if (shown && window.location.hash === `#${WITHHOLDING_ANCHOR}`) section.current?.scrollIntoView?.({ block: 'start' });
  }, [shown]);
  if (!shown) return null;
  const money = (value: string, currency: string) => <bdi className="hp-num">{formatDecimal(value, currency as Currency, language)}</bdi>;
  return (
    <section ref={section} id={WITHHOLDING_ANCHOR} className="hp-report-section hp-split hp-withholding" aria-labelledby="hp-withholding-title" data-testid="withholding-report">
      <h2 id="hp-withholding-title">{t('hosted.withholding.report.title')}</h2>
      {query.data?.totals && (
        <p className="hp-withholding-totals" data-testid="withholding-totals">
          {query.data.totals.map((total) => (
            <span key={total.currency}>{money(total.withheld, total.currency)}</span>
          ))}
        </p>
      )}
      <ul className="hp-withholding-clients">
        {rows.map((r) => {
          const name = r.customerName ?? t('hosted.withholding.report.noClient');
          return (
            <li key={`${r.customerId ?? ''}-${r.currency}`} data-testid="withholding-row">
              <div className="hp-withholding-client">
                <span>{name}</span>
                {money(r.withheld, r.currency)}
              </div>
              {r.items && (
                <details>
                  <summary aria-label={`${name}: ${payments(r.payments)}`}>{payments(r.payments)}</summary>
                  <ul data-testid="withholding-payments">
                    {r.items.map((p) => (
                      <li key={p.paymentId} className="hp-withholding-payment">
                        <span>
                          {money(p.amount, r.currency)}
                          <span className="hp-muted">{[t(`hosted.payments.method.${p.method}`), formatDay(p.receivedOn, language)].join(' · ')}</span>
                        </span>
                        {money(p.withheld, r.currency)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
