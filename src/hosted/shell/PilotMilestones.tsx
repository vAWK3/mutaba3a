/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect } from 'react';
import { CloseIcon } from '../../components/ui/drawer/DrawerFrame';
import { useT } from '../../lib/i18n/core';
import { Scene } from '../components/Scene';
import { pilotCohortOf, trackPilotEvent } from '../analytics/portalAnalytics';
import { firstsReached, hoursSinceStart, nextFirstsMemory, readFirstsMemory, writeFirstsMemory } from '../data/pilot';
import { usePilotMilestones } from '../data/pilotMilestoneQueue';
import { useMomentGate, useMomentRendered } from '../moments/momentGate';
import { answerMoment } from '../moments/momentLedger';
import { usePilot } from '../data/pilotQueries';
import { useMe } from '../session/me';
import { useSaveMomentActive } from '../components/SaveMoment/saveMomentStore';

/**
 * Pilot milestones (plan S5, journey steps 3–4): a small "you did it" on a tester's first scan and first invoice,
 * pilot only. Driven by GET /v1/billing `pilot.firstScanAt` / `firstInvoiceAt` (ADR-298): a first counts when this
 * browser read it null before and reads it set now (`firstsReached`), once each. The card shows the milestone's scene
 * with `motion-milestone`, says what happened, and leaves on its own; reduced motion shows the still.
 */

export { usePilotMilestones };

/** Long enough to read two words after the 0.94 s motion; it can be closed sooner. */
export const MILESTONE_SHOWN_MS = 4000;

/** Reads each billing answer once: remembers the firsts still null, and queues the ones just reached. */
export function PilotMilestones() {
  const me = useMe();
  const { pilot } = usePilot();
  const reach = usePilotMilestones((s) => s.reach);
  const userId = me.user.id;
  useEffect(() => {
    if (!pilot) return;
    const memory = readFirstsMemory(userId);
    const reached = firstsReached(pilot, memory);
    writeFirstsMemory(userId, nextFirstsMemory(pilot, memory));
    if (reached.length === 0) return;
    reach(reached);
    // MUT-758 (ADR-298): the same moment is the "first" event, with the hours from the pilot's start and the cohort (MUT-1663).
    const cohort = pilotCohortOf(pilot.cohort);
    for (const first of reached) {
      const hours = hoursSinceStart(pilot, first);
      trackPilotEvent(first === 'scan' ? 'pilot_first_scan_saved' : 'pilot_first_invoice_issued', hours === null ? { cohort } : { hours_since_start: hours, cohort });
    }
  }, [pilot, userId, reach]);
  return <MilestoneCard />;
}

function MilestoneCard() {
  const t = useT();
  const current = usePilotMilestones((s) => s.queue[0] ?? null);
  const last = usePilotMilestones((s) => s.queue.length <= 1);
  const dismiss = usePilotMilestones((s) => s.dismiss);
  // MUT-628: a celebration plays after the save confirmation's Done, never over its countdown; the queue just waits.
  const saving = useSaveMomentActive();
  // MUT-1226: with the moments arbiter on, only when it chose this celebration (celebration.pilot_milestone).
  const allowed = useMomentGate('celebration.pilot_milestone');
  const showing = saving || !allowed ? null : current;
  useMomentRendered('celebration.pilot_milestone', showing !== null);
  // One moment covers the whole queue: its answer (the card closed, by its timer or the cross) goes in when the last one leaves.
  const close = useCallback(() => {
    if (last) void answerMoment('celebration.pilot_milestone', 'ignored');
    dismiss();
  }, [last, dismiss]);
  useEffect(() => {
    if (!showing) return;
    const timer = window.setTimeout(close, MILESTONE_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [showing, close]);
  return (
    <div className="hp-milestone-region" aria-live="polite">
      {showing && (
        <div key={showing} className="hp-milestone" data-testid={`milestone-${showing}`}>
          <Scene name={showing === 'scan' ? 'milestone-first-scan' : 'milestone-first-invoice'} size={120} className="hp-milestone-art" />
          <span className="hp-milestone-text">{t(`hosted.pilot.milestone.${showing}`)}</span>
          <button type="button" className="hp-milestone-close press" aria-label={t('common.close')} onClick={close}>
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}
