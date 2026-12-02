import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { meterWarns, nextPlanOf, type PlanUsage, type StarterMeter } from '../data/planUsage';
import { formatDay, formatInstant } from '../format/dates';
import { usageLinesOf } from '../data/usageLines';
import type { BillingOverview } from '../api/client';
import { MeterRow } from './MeterRow';
import { UpgradeTo } from './PlanLimitNotice';

/** The meters count by the Asia/Jerusalem month (MUT-735), so the gift's end is that month's first day there. */

/**
 * MUT-705 / MUT-733 / MUT-754 (wireframe mut-733 "meters", variant A): a plan's monthly meters in Billing, as `MeterRow`s:
 * documents, scans and, when the plan caps them, businesses. From 90% the figure and the bar turn butter and "Upgrade to
 * <next plan>" sits under that meter (never on Firm, never while the gift runs, never under businesses); at the cap
 * "Limit reached"; during the gift "No limit until <date>". Partners stay a fine line, as on the Pilot panel.
 */
export function PlanMeters({ usage, billing, canUpgrade }: { usage: PlanUsage; billing: Pick<BillingOverview, 'usage'>; canUpgrade: boolean }) {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  const next = canUpgrade ? nextPlanOf(usage.plan) : null;
  const lines = usageLinesOf(billing);
  const businesses = lines?.lines.find((l) => l.key === 'businesses');
  return (
    <section className="hp-billing-plan hp-plan-meters" aria-labelledby="hp-plan-usage" data-testid="plan-meters">
      <h4 id="hp-plan-usage" className="hp-starter-heading">
        {t('hosted.billing.usage.title')}
      </h4>
      <div className="hp-meter-rows">
        <PlanMeter meter={usage.documents} next={next} />
        <PlanMeter meter={usage.scans} next={next} />
        {businesses && <MeterRow testId="meter-businesses" name={t('hosted.billing.usage.meter.businesses')} used={businesses.used} cap={businesses.cap} tone={businesses.attention ? 'butter' : 'plain'} />}
      </div>
      {lines?.partnersPerBusiness != null && <p className="hp-starter-fine">{tp('hosted.billing.pilot.partners', lines.partnersPerBusiness)}</p>}
      <p className="hp-starter-fine">{t('hosted.billing.usage.resets', { date: formatDay(usage.resetsOn, language) })}</p>
    </section>
  );
}

function PlanMeter({ meter, next }: { meter: StarterMeter; next: ReturnType<typeof nextPlanOf> }) {
  const t = useT();
  const { language } = useLanguage();
  const warn = meterWarns(meter);
  const status = meter.graceUntil
    ? t('hosted.billing.usage.graceUntil', { date: formatInstant(meter.graceUntil, language) })
    : meter.level === 'at_cap'
      ? t('hosted.billing.usage.limitReached')
      : null;
  return (
    <MeterRow testId={`meter-${meter.meter}`} name={t(`hosted.billing.usage.meter.${meter.meter}`)} used={meter.used} cap={meter.limit} tone={warn ? 'butter' : 'plain'} level={meter.level} grace={Boolean(meter.graceUntil)} status={status}>
      {warn && next && (
        <div className="hp-meter-upgrade">
          <UpgradeTo plan={next} asLink />
        </div>
      )}
    </MeterRow>
  );
}
