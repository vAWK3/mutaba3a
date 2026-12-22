import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { CloseIcon } from '../../../components/icons/generated';
import { api, ApiError, type Currency, type HomeCard, type HomeCollectionStep, type HostedProfile } from '../../api/client';
import { trackTodoRowOpened } from '../../analytics/collectionsAnalytics';
import { canChase, dueCardOf, readyFilesOf, stageLabelKey } from '../../data/collectionRules';
import { homeReadKey } from '../../data/profileHomeQueries';
import { useOnline } from '../../data/useOnline';
import { formatDay, todayInZone } from '../../format/dates';
import { useWritableFor } from '../../session/me';
import { useProfileDrawers } from '../../shell/ProfileDrawers';
import { useToast } from '../Toast';
import { Unfold } from '../Unfold';
import { ChaseDrawer } from './ChaseDrawer';
import { CollectionTrack } from './CollectionTrack';
import './collections.css';

/**
 * MUT-2324 (epic MUT-2321, Basel's pick): Home's one "Reminders to send" item (the server's grouped card, capped by it) with a
 * count and ✕ (hidden until tomorrow, Undo), and the separate "Collection file ready" line the ✕ does not touch.
 */
export function CollectionsNeeds({ profile, cards, overflow }: { profile: HostedProfile; cards: readonly HomeCard[] | undefined; overflow: Readonly<Record<string, number>> | undefined }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const queryClient = useQueryClient();
  const drawers = useProfileDrawers();
  const writable = useWritableFor(profile);
  const chase = canChase(profile, writable);
  const [hidden, setHidden] = useState(false);
  const [sending, setSending] = useState<{ customerId: string; currency: Currency } | null>(null);
  const due = dueCardOf(cards);
  const files = readyFilesOf(cards, Object.entries(overflow ?? {}).map(([type, count]) => ({ type, count })));
  const today = todayInZone(profile.timezone);

  const restore = () => {
    setHidden(false);
    void api
      .restoreHomeItem(profile.id, 'collection_steps_due')
      .then(() => queryClient.invalidateQueries({ queryKey: homeReadKey(profile.id) }))
      .catch((error: unknown) => showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr')));
  };

  const dismiss = () => {
    setHidden(true);
    api.dismissHomeItem(profile.id, 'collection_steps_due').then(
      () => showToast(t('hosted.collections.toastHidden'), { tone: 'info', motion: 'undo', action: { label: t('hosted.remind.undo'), onAction: restore } }),
      (error: unknown) => {
        setHidden(false);
        showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
      },
    );
  };

  const open = (row: HomeCollectionStep) => {
    trackTodoRowOpened(row.stage);
    drawers.openChase(row.customerId, row.currency);
  };

  return (
    <>
      {due && (
        <Unfold open={!hidden}>
          <div className="hp-home-box hp-coll-todo" data-testid="collections-todo">
            <div className="hp-coll-head">
              <h3>
                {t('hosted.collections.toSend')} · <bdi>{due.items.length}</bdi>
              </h3>
              <Button type="button" variant="ghost" className="hp-coll-x" onClick={dismiss} disabled={!online} aria-label={t('hosted.collections.hideTillTomorrow')} title={online ? t('hosted.collections.hideTillTomorrow') : t('hosted.collections.needsConn')} data-testid="collections-todo-hide">
                <CloseIcon size={20} />
              </Button>
            </div>
            <ul className="hp-coll-list">
              {due.items.map((row) => (
                <li key={`${row.customerId}:${row.currency}`} data-testid="collections-todo-row">
                  <button type="button" className="hp-coll-row-open press" onClick={() => open(row)}>
                    <span className="hp-coll-grow">
                      <bdi dir="auto">{row.name}</bdi>
                      <span className="hp-coll-line">
                        <CollectionTrack stages={row.stages} sent={row.sent} next={row.stage} />
                        {t(stageLabelKey(row.stage))} · {row.dueOn <= today ? t('hosted.collections.today') : formatDay(row.dueOn, language)}
                      </span>
                    </span>
                  </button>
                  {chase && (
                    <Button type="button" size="sm" disabled={!online} onClick={() => setSending({ customerId: row.customerId, currency: row.currency })} data-testid="collections-todo-send">
                      {t('hosted.collections.send')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </Unfold>
      )}
      {files?.first.subject?.id && (
        <Link to="/p/$profileId/clients/$customerId" params={{ profileId: profile.id, customerId: files.first.subject.id }} className="hp-home-line" data-testid="collections-files-ready">
          <span className="hp-home-line-title">
            <bdi>{t('hosted.collections.filesReady')}</bdi>
          </span>
          <span className="hp-home-count">{files.count}</span>
        </Link>
      )}
      {sending && <ChaseDrawer profile={profile} customerId={sending.customerId} currency={sending.currency} pane={{ kind: 'step' }} place="home_card" onClose={() => setSending(null)} />}
    </>
  );
}
