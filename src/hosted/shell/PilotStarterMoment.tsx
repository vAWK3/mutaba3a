import { useEffect, useRef, useState } from 'react';
import { useT } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { trackPilotEvent } from '../analytics/portalAnalytics';
import { Drawer } from '../components/Drawer';
import { StarterDrops } from '../components/PilotRecapCard';
import { Scene } from '../components/Scene';
import { paymentsClosedOf } from '../data/billingView';
import { pilotEventContext, type PilotStarterSheet } from '../data/pilotEnd';
import { usePilotStarter } from '../data/pilotQueries';
import { useMomentGate, useMomentRendered, useMomentsOn } from '../moments/momentGate';
import { answerMoment } from '../moments/momentLedger';
import { useAccountDrawers } from './AccountDrawers';
import { Figures } from './PilotRecapMoment';
import type { BillingOverview } from '../api/client';

const MOMENT_ID = 'notice.pilot_starter';

/**
 * MUT-1697 (epic MUT-1101, M2; moments catalog 1.9.0): "You're now on Starter", once per person across devices (the server's
 * ledger), after the grace. A drawer over Home, drawn only when the arbiter chose `notice.pilot_starter`: the `pilot-ended`
 * scene at 120 px with its settle (ANIMATION-SPEC 14: the records go into the box, both tones the same), the recap, what
 * Starter no longer includes and that nothing is deleted. The creator picks a plan or says Later. Nothing here counts: the
 * numbers are the server's `pilotRecap`. Needs the moments engine: without the ledger it would open on every visit.
 */
export function PilotStarterMoment() {
  const on = useMomentsOn();
  const { sheet, billing } = usePilotStarter(on);
  const chosen = useMomentGate(MOMENT_ID);
  // Kept from the first draw: the sheet must not change under the person when the cache moves.
  const [frozen, setFrozen] = useState(sheet);
  if (frozen === null && sheet !== null && chosen) setFrozen(sheet);
  const [closed, setClosed] = useState(false);
  const showing = on && chosen && !closed && frozen !== null;
  useMomentRendered(MOMENT_ID, showing);
  if (!showing || !billing) return null;
  return <Sheet sheet={frozen} billing={billing} onClosed={() => setClosed(true)} />;
}

function Sheet({ sheet, billing, onClosed }: { sheet: PilotStarterSheet; billing: BillingOverview; onClosed: () => void }) {
  const t = useT();
  const drawers = useAccountDrawers();

  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current || sheet.recap === null) return;
    viewed.current = true;
    const context = pilotEventContext(billing);
    if (context) trackPilotEvent('pilot_recap_viewed', { place: 'sheet', ...context });
  }, [billing, sheet.recap]);

  const finish = (answer: 'accept' | 'later' | 'ignored') => {
    onClosed();
    void answerMoment(MOMENT_ID, answer);
  };
  const choose = () => {
    finish('accept');
    drawers.openBilling();
  };

  return (
    <Drawer
      title={t('hosted.billing.pilotEnd.starter.heading')}
      onClose={() => finish('ignored')}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button variant="secondary" onClick={() => finish('later')}>
            {t('hosted.pilotWelcome.later')}
          </Button>
          <Button variant="primary" onClick={choose}>
            {t(paymentsClosedOf(billing) ? 'hosted.billing.pilotEnd.view' : 'hosted.billing.pilotEnd.choose')}
          </Button>
        </div>
      }
    >
      <div className="hp-pilot-recap-sheet hp-pilot-starter-sheet" data-testid="pilot-starter-sheet">
        <Scene name="pilot-ended" size={120} motion="pilot-ended-settle" className="hp-pilot-ended-art" />
        {sheet.recap && <Figures recap={sheet.recap} />}
        <StarterDrops drops={sheet.drops} />
        <p className="hp-starter-fine">{t('hosted.billing.pilotEnd.starter.kept')}</p>
      </div>
    </Drawer>
  );
}
