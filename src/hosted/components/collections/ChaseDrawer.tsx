import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, ApiError, type CollectionCurrency, type Currency, type CustomerCollections, type HostedProfile } from '../../api/client';
import { useCustomer } from '../../data/queries';
import { useCustomerCollections, useCollectionActions } from '../../data/collectionQueries';
import { canChase, stageLabelKey, stageNumber } from '../../data/collectionRules';
import { saveBlobAs } from '../../data/download';
import type { MessageLanguage, ReminderPlace } from '../../data/reminderRules';
import { daysUntil, todayInZone } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { useWritableFor } from '../../session/me';
import { Drawer } from '../Drawer';
import { RemindPane, type RemindStep } from '../reminders/RemindDrawer';
import { useToast } from '../Toast';
import { ChaseCard, type ChasePane } from './ChaseCard';
import { AttachPane, DownloadPane, LogPane, PausePane, SettingsPane } from './ChasePanes';
import { PaneFooter, PaneFooterSlot } from './PaneFooter';
import './collections.css';

/**
 * MUT-2324 (epic MUT-2321): the chase drawer. Its home is the customer's chase card; the panes (send the step, pause, log, attach,
 * download, the steps for every customer) swap the body in the same drawer (DESIGN.md), and closing a pane goes back to the card.
 * Opened straight on a pane (from the customer page, or a due row), closing it closes the drawer.
 */
export interface ChaseDrawerProps {
  profile: HostedProfile;
  customerId: string;
  currency: Currency;
  /** Absent: the card. */
  pane?: ChasePane | undefined;
  place: ReminderPlace;
  /** From a list: the card links to the customer page. */
  customerLink?: boolean;
  onClose: () => void;
}

export function ChaseDrawer({ profile, customerId, currency, pane: initial, place, customerLink, onClose }: ChaseDrawerProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const writable = useWritableFor(profile);
  const chase = canChase(profile, writable);
  const query = useCustomerCollections(profile.id, customerId);
  const customer = useCustomer(profile.id, customerId);
  const [pane, setPane] = useState<ChasePane | undefined>(initial);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const { log } = useCollectionActions(profile.id);

  const data: CustomerCollections | undefined = query.data;
  const entry: CollectionCurrency | undefined = data?.currencies.find((c) => c.currency === currency);
  const name = customer.data?.name ?? '';
  const open = entry?.sequence && entry.sequence.state === 'ACTIVE' ? entry.sequence : null;
  const next = open?.nextStep ?? null;
  const step: RemindStep | undefined = open && next ? { stage: next.stage, sequenceId: open.id, deadlineOn: next.deadlineOn } : undefined;

  const back = () => (initial ? onClose() : setPane(undefined));
  const close = pane ? back : onClose;
  const closeLabel = t('common.close');
  const common = { profile, customerId, customerName: name, currency, onDone: back };

  const printLetter = async (stage: 'final' | 'prelegal', letterLanguage: MessageLanguage) => {
    try {
      saveBlobAs(await api.collectionLetter(profile.id, customerId, currency, stage, letterLanguage), `${stage}-letter.pdf`);
      log.mutate(
        { customerId, body: { currency, channel: 'letter', stage } },
        {
          onSuccess: () => {
            showToast(t('hosted.collections.toastRec', { stage: t(stageLabelKey(stage)), name }), { tone: 'info' });
            back();
          },
          onError: (error) => showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr')),
        },
      );
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
    }
  };

  // The message pane is the Remind drawer's own content, framed as a pane of this drawer.
  const stepping = pane?.kind === 'step' && !!step && !!entry && !!name;
  const title = stepping
    ? `${t(stageLabelKey(step.stage))} · ${name}`
    : pane && pane.kind !== 'step'
      ? t({ pause: 'hosted.collections.pause', log: 'hosted.collections.addContact', attach: 'hosted.collections.attach', export: 'hosted.collections.download', settings: 'hosted.collections.stepsAll' }[pane.kind])
      : name;
  const letter = step && (step.stage === 'final' || step.stage === 'prelegal') ? step.stage : null;
  const lateDays = entry?.oldestDueOn ? Math.max(0, -daysUntil(todayInZone(profile.timezone), entry.oldestDueOn)) : 0;

  return (
    <PaneFooterSlot.Provider value={slot}>
      <Drawer title={title} onClose={close} closeLabel={closeLabel} footer={pane ? <div ref={setSlot} style={{ display: 'contents' }} /> : undefined}>
        <div data-testid="chase-drawer" className="hp-coll-card">
          {pane && !initial && (
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={back}>
                {t('common.back')}
              </Button>
            </div>
          )}
          {!data || !entry ? (
            query.isError ? (
              <Button type="button" variant="ghost" onClick={() => void query.refetch()}>
                {t('hosted.remind.retry')}
              </Button>
            ) : (
              <p className="hp-muted">{query.isLoading ? t('common.loading') : t('hosted.remind.noLate')}</p>
            )
          ) : stepping ? (
            <RemindPane
              profile={profile}
              customerId={customerId}
              customerName={name}
              currency={currency}
              place={place}
              step={step}
              onClose={back}
              onPrintLetter={letter ? (lang) => void printLetter(letter, lang) : undefined}
              onCalledInstead={() => setPane({ kind: 'log', stage: step.stage })}
              frame={(body, footer) => (
                <>
                  <p className="hp-muted">
                    {t('hosted.collections.stageOfN', stageNumber(open!.stages, step.stage))} · <bdi>{formatDecimal(entry.outstanding, currency, language)}</bdi> · {tp('hosted.remind.lateBy', lateDays)}
                  </p>
                  {body}
                  <PaneFooter>{footer}</PaneFooter>
                </>
              )}
            />
          ) : pane?.kind === 'pause' ? (
            <PausePane {...common} />
          ) : pane?.kind === 'log' ? (
            <LogPane {...common} stage={pane.stage} />
          ) : pane?.kind === 'attach' ? (
            <AttachPane {...common} initialKind={pane.evidence} />
          ) : pane?.kind === 'export' ? (
            <DownloadPane {...common} entry={entry} />
          ) : pane?.kind === 'settings' ? (
            <SettingsPane profile={profile} onDone={back} />
          ) : (
            <>
              <div className="hp-coll-head">
                <span>
                  <bdi>{formatDecimal(entry.outstanding, currency, language)}</bdi>
                  {entry.oldestDueOn && <span className="hp-muted"> · {tp('hosted.remind.lateBy', lateDays)}</span>}
                </span>
                {customerLink && (
                  <Link to="/p/$profileId/clients/$customerId" params={{ profileId: profile.id, customerId }} onClick={onClose}>
                    {t('hosted.collections.customerPage')}
                  </Link>
                )}
              </div>
              <ChaseCard profile={profile} customerId={customerId} customerName={name} data={data} entry={entry} chase={chase} writable={writable} onPane={setPane} />
            </>
          )}
        </div>
      </Drawer>
    </PaneFooterSlot.Provider>
  );
}
