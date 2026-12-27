import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { PauseIcon } from '../../../components/icons/generated';
import type { Currency, HostedProfile } from '../../api/client';
import { trackChaseCardOpened } from '../../analytics/collectionsAnalytics';
import { useRuns } from '../../data/collectionQueries';
import { allSent, canChase, collectionsFor, rowAction, runKey, stageLabelKey } from '../../data/collectionRules';
import { formatDay, todayInZone } from '../../format/dates';
import { useMe, useWritableFor } from '../../session/me';
import { useProfileDrawers } from '../../shell/ProfileDrawers';
import { ChaseDrawer } from './ChaseDrawer';
import { CollectionTrack } from './CollectionTrack';
import { useStartSteps } from './useStartSteps';
import './collections.css';

/**
 * MUT-2324 (epic MUT-2321): a To collect row's collections line and actions, for one customer and currency. A step due: the
 * mini track and Send. Running or paused: the line and Open. Nothing running and late: Remind in steps beside Remind. With
 * Collections off (or while the runs load) it is `children`, the row as it was.
 */
export interface CollectionRowActionsProps {
  profile: HostedProfile;
  customerId: string;
  customerName: string;
  currency: Currency;
  late: boolean;
  /** Today's Remind (absent where the list has none). */
  children?: ReactNode;
}

export function CollectionRowActions(props: CollectionRowActionsProps) {
  const { user } = useMe();
  if (!collectionsFor(props.profile, user.features)) return <>{props.children}</>;
  return <Actions {...props} />;
}

function Actions({ profile, customerId, customerName, currency, late, children }: CollectionRowActionsProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const writable = useWritableFor(profile);
  const chase = canChase(profile, writable);
  const runs = useRuns(profile.id, true);
  const drawers = useProfileDrawers();
  const starter = useStartSteps(profile);
  const [sending, setSending] = useState(false);
  const today = todayInZone(profile.timezone);
  const key = runKey(customerId, currency);
  const run = runs.data?.runs.get(key);
  // Only a late row reads File closed: a payment not yet due was never in the file.
  const closed = !run && late && runs.data?.closed.has(key) === true;
  const action = rowAction(run, today, closed);

  if (!runs.data) return <>{children}</>;

  const openCard = () => {
    trackChaseCardOpened('to_collect');
    drawers.openChase(customerId, currency);
  };
  const line = (): ReactNode => {
    if (closed) {
      return (
        <span className="hp-coll-line" data-testid="collect-line">
          {t('hosted.collections.fileClosed')}
        </span>
      );
    }
    if (!run) return null;
    let words: ReactNode;
    if (run.state === 'PAUSED') {
      words = (
        <>
          <PauseIcon size={16} />
          {run.promisedOn ? t('hosted.collections.pausedUntil', { day: formatDay(run.promisedOn, language) }) : t('hosted.collections.pausedR', { reason: t(`hosted.collections.reason.${run.pauseReason ?? 'OTHER'}`) })}
        </>
      );
    } else if (run.stage && run.dueOn) {
      const day = action === 'send' ? t('hosted.collections.today') : formatDay(run.dueOn, language);
      words = <span className={action === 'send' ? 'hp-coll-due' : undefined}>{`${t(stageLabelKey(run.stage))} · ${day}`}</span>;
    } else {
      // Every step sent: the collection file's chip where there is one (the card's own reading of Ready).
      words = run.file ? (
        <span className="hp-coll-due" data-testid="collect-file">
          {t('hosted.collections.fileTitle')} · {run.file.missing === 0 ? t('hosted.collections.fileReady') : tp('hosted.collections.missingN', run.file.missing)}
        </span>
      ) : allSent(run.stages, run.sent) ? (
        t('hosted.collections.allSent')
      ) : null;
    }
    return (
      <span className="hp-coll-line" data-testid="collect-line">
        <CollectionTrack stages={run.stages} sent={run.sent} next={run.stage} />
        {words}
      </span>
    );
  };

  return (
    // The row itself opens something else: these buttons keep their taps and keys. Escape goes on, to close the drawer below.
    <span className="hp-coll-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}>
      {line()}
      {action === 'send' && chase && (
        <Button type="button" size="sm" onClick={() => setSending(true)} data-testid="collect-send">
          {t('hosted.collections.send')}
        </Button>
      )}
      {(action === 'open' || (action === 'send' && !chase)) && (
        <Button type="button" variant="ghost" size="sm" onClick={openCard} data-testid="collect-open">
          {t('hosted.collections.open')}
        </Button>
      )}
      {action === 'start' && late && chase && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={starter.busy}
          data-testid="collect-start"
          onClick={() => void starter.start({ customerId, customerName, currency, from: 'to_collect', openStep: () => setSending(true) })}
        >
          {t('hosted.collections.startSteps')}
        </Button>
      )}
      {action === 'start' && children}
      {/* On the page itself: the list around the row is a size container, and older browsers keep a fixed drawer inside one. */}
      {sending && createPortal(<ChaseDrawer profile={profile} customerId={customerId} currency={currency} pane={{ kind: 'step' }} place="owed_row" onClose={() => setSending(false)} />, document.body)}
    </span>
  );
}
