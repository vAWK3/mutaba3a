import { useState } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { isSellable } from '../data/billingView';
import { hidePilotLine, pilotLineHidden, pilotTierOf, pilotEndNoticeOf, type PilotEndNotice } from '../data/pilotEnd';
import { usePilot } from '../data/pilotQueries';
import { formatInstant } from '../format/dates';
import { useMe } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';
import type { BillingOverview } from '../api/client';

/**
 * MUT-1106 (epic MUT-1101, layout A): the Home line for a pilot's last month: one quiet line with the end date and
 * "Choose a plan". From 7 days it turns butter; in the last 3 days and in the grace it can't be hidden (the trial line's
 * rule, MUT-418). A co-owner sees the date and who manages the plan, never a pay button. Gone once the person pays or
 * Starter starts. Hiding is remembered on this device for 3 days.
 */
export function PilotEndLine() {
  const me = useMe();
  const { billing } = usePilot();
  const [, setHiddenNow] = useState(0);
  const now = new Date();
  const notice = pilotEndNoticeOf(billing, me, now);
  if (!notice || !billing) return null;
  if (notice.dismissible && pilotLineHidden(me.user.id, now)) return null;
  return <Line notice={notice} billing={billing} onHide={() => { hidePilotLine(me.user.id, new Date()); setHiddenNow((n) => n + 1); }} />;
}

function Line({ notice, billing, onHide }: { notice: PilotEndNotice; billing: BillingOverview; onHide: () => void }) {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  const drawers = useAccountDrawers();
  const date = (iso: string) => formatInstant(iso, language);
  const text =
    notice.kind === 'grace'
      ? t('hosted.billing.pilotEnd.line.grace', { date: date(notice.starterOn) })
      : notice.kind === 'running' && notice.stage === 'end'
        ? t('hosted.billing.pilotEnd.line.today')
        : notice.kind === 'running' && notice.stage === 'd1'
          ? t('hosted.billing.pilotEnd.line.tomorrow')
          : notice.strong
            ? tp('hosted.billing.pilotEnd.line.daysLeft', notice.daysLeft, { date: date(notice.endsAt) })
            : t('hosted.billing.pilotEnd.line.ends', { date: date(notice.endsAt) });
  const tier = pilotTierOf(billing);
  const choose = () => {
    if (tier && isSellable(billing)) drawers.openUpgrade(tier);
    else drawers.openBilling();
  };
  return (
    <section className="hp-trial-line hp-pilot-line" data-tone={notice.strong ? 'butter' : undefined} aria-label={t('hosted.billing.pilotEnd.label')} data-testid="pilot-end-line">
      <p>
        {text}
        {notice.manager !== null && ` · ${t('hosted.billing.pilotEnd.managedBy', { name: notice.manager })}`}
        {' · '}
        {notice.manager === null ? (
          <button type="button" className="hp-link-button" onClick={choose}>
            {t('hosted.billing.pilotEnd.choose')}
          </button>
        ) : (
          <button type="button" className="hp-link-button" onClick={() => drawers.openBilling()}>
            {t('hosted.billing.pilotEnd.view')}
          </button>
        )}
        {notice.dismissible && (
          <>
            {' · '}
            <button type="button" className="hp-link-button" onClick={onHide}>
              {t('hosted.billing.pilotEnd.hide')}
            </button>
          </>
        )}
      </p>
    </section>
  );
}
