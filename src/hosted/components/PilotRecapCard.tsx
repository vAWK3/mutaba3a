import { useEffect, useRef } from 'react';
import { useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { trackPilotEvent } from '../analytics/portalAnalytics';
import { pilotEventContext, recapShownOf, recapTimeOf, type PilotRecap } from '../data/pilotEnd';
import type { BillingOverview } from '../api/client';

/**
 * MUT-1106 (layout A): "Your pilot": what the tester recorded, from the server's `pilotRecap` (never counted here).
 * Counts first, then the time as "about N hours" (hours rounded down, minutes under one hour); a count of 0 has no
 * line and a recap with nothing counted has no card. After the end it also lists what Starter drops, only what they
 * used, as used → limit, and says nothing is deleted.
 */
export function PilotRecapCard({ billing, recap, ended }: { billing: BillingOverview; recap: PilotRecap; ended: boolean }) {
  return recapShownOf(recap) ? <Card billing={billing} recap={recap} ended={ended} /> : null;
}

function Card({ billing, recap, ended }: { billing: BillingOverview; recap: PilotRecap; ended: boolean }) {
  const t = useT();
  const tp = useTp();
  useRecapViewed(billing);
  const time = recapTimeOf(recap.minutesSaved);
  return (
    <section className="hp-billing-plan hp-pilot-recap" aria-labelledby="hp-pilot-recap" data-testid="pilot-recap">
      <h4 id="hp-pilot-recap" className="hp-starter-heading">
        {t('hosted.billing.pilotEnd.recap.title')}
      </h4>
      <ul className="hp-pilot-recap-list">
        {recap.transactions > 0 && <li data-testid="pilot-recap-transactions">{tp('hosted.billing.pilotEnd.recap.transactions', recap.transactions)}</li>}
        {recap.allocationNumbers > 0 && <li data-testid="pilot-recap-allocations">{tp('hosted.billing.pilotEnd.recap.allocations', recap.allocationNumbers)}</li>}
        {time && <li data-testid="pilot-recap-time">{tp(`hosted.billing.pilotEnd.recap.${time.unit}`, time.n)}</li>}
      </ul>
      {ended && <StarterDrops drops={recap.starterDrops} />}
      {ended && <p className="hp-starter-fine">{t('hosted.billing.pilotEnd.starter.kept')}</p>}
    </section>
  );
}

/** "On Starter": what the plan no longer includes, only what the person used, as used → limit. Nothing when they used none of it. */
export function StarterDrops({ drops }: { drops: PilotRecap['starterDrops'] }) {
  const t = useT();
  if (drops.length === 0) return null;
  return (
    <div data-testid="pilot-recap-drops">
      <h4 className="hp-starter-heading">{t('hosted.billing.pilotEnd.starter.title')}</h4>
      <ul className="hp-pilot-recap-list">
        {drops.map((drop) => (
          <li key={drop.key}>
            {drop.key === 'allocation_api'
              ? t('hosted.billing.pilotEnd.starter.allocation_api')
              : t(`hosted.billing.pilotEnd.starter.${drop.key}`, { used: String(drop.used), cap: String(drop.starterCap) })}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Once per opening: the recap came into view in the Billing panel (contract 2.29.0, `place: panel`). */
function useRecapViewed(billing: BillingOverview) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const context = pilotEventContext(billing);
    if (context) trackPilotEvent('pilot_recap_viewed', { place: 'panel', ...context });
  }, [billing]);
}
