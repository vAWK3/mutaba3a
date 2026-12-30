import { useEffect, useRef, useState } from 'react';
import { useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { Button } from '../../components/ui/Button';
import { trackPilotEvent } from '../analytics/portalAnalytics';
import { Drawer } from '../components/Drawer';
import { usePilotNoticeText } from '../components/usePilotNoticeText';
import { isSellable, paymentsClosedOf } from '../data/billingView';
import { pilotEventContext, pilotRecapSheetOf, pilotTierOf, recapTimeOf, type PilotRecap } from '../data/pilotEnd';
import { usePilot } from '../data/pilotQueries';
import { useMomentGate, useMomentRendered, useMomentsOn } from '../moments/momentGate';
import { answerMoment } from '../moments/momentLedger';
import { useMe } from '../session/me';
import { useAccountDrawers } from './AccountDrawers';

const MOMENT_ID = 'notice.pilot_recap';

/**
 * MUT-1697 (epic MUT-1101, M1; moments catalog 1.9.0): the recap sheet at 7 days, once per person across devices (the
 * server's ledger). A drawer over Home, drawn only when the arbiter chose `notice.pilot_recap`: the Home line's sentence as
 * the title, the person's own numbers set large, no illustration. The creator picks a plan or says Later; a co-owner sees
 * who manages the plan and Done. Nothing here counts: the numbers are the server's `pilotRecap` / `sharedPilotRecap`.
 */
export function PilotRecapMoment() {
  const on = useMomentsOn();
  const { billing } = usePilot();
  const me = useMe();
  const sheet = on ? pilotRecapSheetOf(billing, me, new Date()) : null;
  const chosen = useMomentGate(MOMENT_ID);
  // Kept from the first draw: the sheet must not change under the person when the cache moves.
  const [frozen, setFrozen] = useState(sheet);
  if (frozen === null && sheet !== null && chosen) setFrozen(sheet);
  const [closed, setClosed] = useState(false);
  const showing = chosen && !closed && frozen !== null;
  useMomentRendered(MOMENT_ID, showing);
  if (!showing || !billing) return null;
  return <Sheet sheet={frozen} billing={billing} onClosed={() => setClosed(true)} />;
}

function Sheet({ sheet, billing, onClosed }: { sheet: NonNullable<ReturnType<typeof pilotRecapSheetOf>>; billing: NonNullable<ReturnType<typeof usePilot>['billing']>; onClosed: () => void }) {
  const t = useT();
  const drawers = useAccountDrawers();
  const text = usePilotNoticeText()(sheet.notice);
  const creator = sheet.manager === null;
  const tier = pilotTierOf(billing);

  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    const context = pilotEventContext(billing);
    if (context) trackPilotEvent('pilot_recap_viewed', { place: 'sheet', ...context });
  }, [billing]);

  const finish = (answer: 'accept' | 'later' | 'ignored') => {
    onClosed();
    void answerMoment(MOMENT_ID, answer);
  };
  const choose = () => {
    finish('accept');
    if (tier && isSellable(billing)) drawers.openUpgrade(tier);
    else drawers.openBilling();
  };

  return (
    <Drawer
      title={text}
      onClose={() => finish('ignored')}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          {creator ? (
            <>
              <Button variant="secondary" onClick={() => finish('later')}>
                {t('hosted.pilotWelcome.later')}
              </Button>
              <Button variant="primary" onClick={choose}>
                {t(paymentsClosedOf(billing) ? 'hosted.billing.pilotEnd.view' : 'hosted.billing.pilotEnd.choose')}
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={() => finish('ignored')}>
              {t('hosted.billing.change.done')}
            </Button>
          )}
        </div>
      }
    >
      <div className="hp-pilot-recap-sheet" data-testid="pilot-recap-sheet">
        {sheet.manager !== null && <p className="hp-pilot-recap-sheet-manager">{t('hosted.billing.pilotEnd.managedBy', { name: sheet.manager })}</p>}
        <Figures recap={sheet.recap} />
      </div>
    </Drawer>
  );
}

/** The recap's lines, counts first then the time; the count in each is set large when the sentence carries it as digits. */
export function Figures({ recap }: { recap: PilotRecap }) {
  const tp = useTp();
  const time = recapTimeOf(recap.minutesSaved);
  const lines = [
    recap.transactions > 0 ? { key: 'transactions', n: recap.transactions, text: tp('hosted.billing.pilotEnd.recap.transactions', recap.transactions) } : null,
    recap.allocationNumbers > 0 ? { key: 'allocations', n: recap.allocationNumbers, text: tp('hosted.billing.pilotEnd.recap.allocations', recap.allocationNumbers) } : null,
    time ? { key: 'time', n: time.n, text: tp(`hosted.billing.pilotEnd.recap.${time.unit}`, time.n) } : null,
  ].filter((line): line is { key: string; n: number; text: string } => line !== null);
  return (
    <ul className="hp-pilot-figures">
      {lines.map((line, i) => (
        <li key={line.key} className="hp-pilot-figure-row" style={{ '--hp-row': i } as React.CSSProperties} data-testid={`pilot-recap-sheet-${line.key}`}>
          <FigureText n={line.n} text={line.text} />
        </li>
      ))}
    </ul>
  );
}

/** The sentence with its number wrapped for the large figure type; a sentence that spells the number in words stays as it is. */
function FigureText({ n, text }: { n: number; text: string }) {
  const digits = String(n);
  const at = text.indexOf(digits);
  if (at < 0) return <span className="hp-pilot-figure-label">{text}</span>;
  return (
    <>
      {text.slice(0, at)}
      <span className="hp-pilot-figure num">{digits}</span>
      <span className="hp-pilot-figure-label">{text.slice(at + digits.length)}</span>
    </>
  );
}
