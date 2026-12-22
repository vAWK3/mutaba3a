import { useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import {
  AttachIcon,
  CheckIcon,
  CollectionFileIcon,
  DownloadIcon,
  InfoIcon,
  PauseIcon,
  PendingIcon,
  PhoneCallIcon,
  PhoneCallRtlIcon,
  PreLegalNoticeIcon,
  PreLegalNoticeRtlIcon,
  QuoteIcon,
  QuoteRtlIcon,
  RegisteredMailIcon,
  ResumeIcon,
  ResumeRtlIcon,
  SettingsIcon,
  SignatureIcon,
  SignatureRtlIcon,
  TaxInvoiceIcon,
} from '../../../components/icons/generated';
import { api, ApiError, type CollectionCurrency, type CollectionEvidence, type CollectionEvidenceKind, type CollectionLevel, type CollectionStage, type CustomerCollections, type HostedProfile } from '../../api/client';
import { trackLevelTapped } from '../../analytics/collectionsAnalytics';
import { collectionKey, useCollectionActions, useCollectionPolicy, useSetLevel } from '../../data/collectionQueries';
import { nextBoxOf, stageLabelKey, stagesOfLevel } from '../../data/collectionRules';
import { downloadNavigator } from '../../data/download';
import { canAddClient } from '../../data/incomeAffordances';
import { useOnline } from '../../data/useOnline';
import { formatDay, formatInstant, todayInZone } from '../../format/dates';
import { useQueryClient } from '@tanstack/react-query';
import { InPlaceConfirm, useConfirmStep } from '../InPlaceConfirm';
import { useToast } from '../Toast';
import { Unfold } from '../Unfold';
import { CollectionTrack } from './CollectionTrack';
import { useStartSteps } from './useStartSteps';
import './collections.css';

/**
 * MUT-2324 (epic MUT-2321): one customer's chase card in one currency: the level, the track, the next thing to do, the contact
 * log (folded) and the collection file. The same card on the customer page and in the drawer; who may do what is the server's
 * role table (owners and co-owners all; a bookkeeper the steps; an accountant reads).
 */
export type ChasePane = { kind: 'step' } | { kind: 'pause' } | { kind: 'log'; stage?: CollectionStage } | { kind: 'attach'; evidence: CollectionEvidenceKind } | { kind: 'export' } | { kind: 'settings' };

export interface ChaseCardProps {
  profile: HostedProfile;
  customerId: string;
  customerName: string;
  data: CustomerCollections;
  entry: CollectionCurrency;
  /** May start, send, log, pause, resume and stop. */
  chase: boolean;
  writable: boolean;
  onPane: (pane: ChasePane) => void;
}

export function ChaseCard({ profile, customerId, customerName, data, entry, chase, writable, onPane }: ChaseCardProps) {
  const { t, language, direction } = useLanguage();
  const tp = useTp();
  const online = useOnline();
  const showToast = useToast();
  const rtl = direction === 'rtl';
  const owner = canAddClient(profile, writable);
  const { resume } = useCollectionActions(profile.id);
  const setLevel = useSetLevel(profile.id, customerId);
  const starter = useStartSteps(profile);
  const [levelHelp, setLevelHelp] = useState(false);
  const { currency, sequence } = entry;
  const open = sequence && sequence.state !== 'ENDED' ? sequence : null;
  const closed = !open && !!entry.case.actedAt;
  const box = nextBoxOf(sequence, closed);
  const stages = open?.stages ?? stagesOfLevel(data.level);
  const sent = open?.stepsSent.map((s) => s.stage) ?? [];
  const next = open?.nextStep ?? null;

  const fail = (error: unknown) => showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
  const pickLevel = (level: CollectionLevel) => {
    trackLevelTapped(level);
    setLevel.mutate(level, { onError: fail });
  };
  const start = () => void starter.start({ customerId, customerName, currency, from: 'card', openStep: () => onPane({ kind: 'step' }) });

  const caption = (stage: CollectionStage): string => {
    const done = open?.stepsSent.find((s) => s.stage === stage);
    if (done) return formatDay(done.on, language);
    if (next?.stage !== stage) return '';
    if (open?.state === 'PAUSED') return open.promisedOn ? t('hosted.collections.pausedUntil', { day: formatDay(open.promisedOn, language) }) : '';
    return next.due ? t('hosted.collections.today') : formatDay(next.dueOn, language);
  };
  const pausedText = open?.promisedOn
    ? t('hosted.collections.pausedUntil', { day: formatDay(open.promisedOn, language) })
    : t('hosted.collections.pausedR', { reason: t(`hosted.collections.reason.${open?.pauseReason ?? 'OTHER'}`) });

  const nextBox: Record<typeof box, ReactNode> = {
    not_started: (
      <>
        <p className="hp-coll-grow">
          <b>{t('hosted.collections.startSteps')}</b>
        </p>
        {chase && (
          <Button type="button" onClick={start} isLoading={starter.busy} disabled={!online} data-testid="chase-start">
            {t('hosted.collections.startSteps')}
          </Button>
        )}
      </>
    ),
    due: (
      <>
        <p className="hp-coll-grow">
          <b>{next && t(stageLabelKey(next.stage))}</b>
          <span className="hp-coll-sub">{t('hosted.collections.today')}</span>
        </p>
        {chase && (
          <Button type="button" onClick={() => onPane({ kind: 'step' })} disabled={!online} data-testid="chase-send">
            {t('hosted.collections.send')}
          </Button>
        )}
      </>
    ),
    upcoming: (
      <p className="hp-coll-grow">
        <b>{next && t(stageLabelKey(next.stage))}</b>
        <span className="hp-coll-sub">{next && t('hosted.collections.fromDate', { day: formatDay(next.dueOn, language) })}</span>
      </p>
    ),
    paused: (
      <>
        <p className="hp-coll-grow">
          <b>{pausedText}</b>
        </p>
        {chase && (
          <Button type="button" variant="secondary" disabled={!online} isLoading={resume.isPending} data-testid="chase-resume" onClick={() => resume.mutate({ customerId, currency }, { onSuccess: () => showToast(t('hosted.collections.toastResumed'), { tone: 'info' }), onError: fail })}>
            {rtl ? <ResumeRtlIcon size={20} /> : <ResumeIcon size={20} />}
            {t('hosted.collections.resume')}
          </Button>
        )}
      </>
    ),
    all_sent: (
      <p className="hp-coll-grow">
        <b>{t('hosted.collections.allSent')}</b>
      </p>
    ),
    closed: (
      <>
        <p className="hp-coll-grow">
          <b>{t('hosted.collections.fileClosed')}</b>
        </p>
        {chase && (
          <Button type="button" variant="secondary" onClick={start} disabled={!online} data-testid="chase-reopen">
            {t('hosted.collections.reopen')}
          </Button>
        )}
      </>
    ),
  };

  return (
    <div className="hp-coll-card" data-testid="chase-card" data-currency={currency}>
      <div className="hp-coll-head">
        <h3>{t('hosted.collections.stepsTitle')}</h3>
        {owner && open && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onPane({ kind: 'settings' })} data-testid="chase-settings">
            <SettingsIcon size={20} />
            {t('hosted.collections.stepsAll')}
          </Button>
        )}
      </div>
      {!closed &&
        (data.levelEditable && writable ? (
          <>
            <div className="hp-coll-level">
              <SegmentedControl<CollectionLevel>
                ariaLabel={t('hosted.collections.stepsTitle')}
                options={[
                  { value: 'REMINDERS', label: t('hosted.collections.lvlReminders'), disabled: !online },
                  { value: 'ESCALATE', label: t('hosted.collections.lvlEscalate'), disabled: !online },
                ]}
                value={data.level}
                onChange={pickLevel}
              />
              <button type="button" className="hp-info-button press" aria-label={t('hosted.collections.lvlHelp')} title={t('hosted.collections.lvlHelp')} aria-expanded={levelHelp} onClick={() => setLevelHelp((v) => !v)}>
                <InfoIcon size={20} />
              </button>
            </div>
            <Unfold open={levelHelp}>
              <p role="note" className="hp-info-line">
                {t('hosted.collections.lvlHelp')}
              </p>
            </Unfold>
          </>
        ) : (
          <span className="hp-muted">{t(data.level === 'ESCALATE' ? 'hosted.collections.lvlEscalate' : 'hosted.collections.lvlReminders')}</span>
        ))}
      {open && <CollectionTrack stages={stages} sent={sent} next={next?.stage ?? null} caption={caption} />}
      <div className="hp-coll-next">{nextBox[box]}</div>
      {open && chase && (
        <div className="hp-coll-actions">
          {open.state === 'ACTIVE' && next && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onPane({ kind: 'pause' })} disabled={!online} data-testid="chase-pause">
              <PauseIcon size={20} />
              {t('hosted.collections.pause')}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => onPane({ kind: 'log' })} data-testid="chase-log">
            {rtl ? <PhoneCallRtlIcon size={20} /> : <PhoneCallIcon size={20} />}
            {t('hosted.collections.addContact')}
          </Button>
        </div>
      )}
      <ContactLog entry={entry} />
      {profile.business && entry.case.available && <CollectionFileSection profile={profile} customerId={customerId} customerName={customerName} entry={entry} owner={owner} onPane={onPane} tp={tp} />}
    </div>
  );
}

function ContactLog({ entry }: { entry: CollectionCurrency }) {
  const { t, language } = useLanguage();
  const [shown, setShown] = useState(false);
  const channel = (c: CollectionCurrency['contacts'][number]) =>
    c.channel === 'whatsapp' || c.channel === 'email' || c.channel === 'copy' || c.channel === 'document_email'
      ? t(`hosted.remind.channel.${c.channel}`)
      : t(`hosted.collections.channel.${c.registered ? 'registered' : c.channel}`);
  return (
    <div>
      <button type="button" className="hp-coll-fold" aria-expanded={shown} onClick={() => setShown((v) => !v)} data-testid="chase-log-toggle">
        {t('hosted.collections.log')} · <bdi>{entry.attempts}</bdi> <span aria-hidden="true">{shown ? '▴' : '▾'}</span>
      </button>
      <Unfold open={shown}>
        {entry.contacts.length === 0 ? (
          <p className="hp-muted">{t('hosted.collections.noLog')}</p>
        ) : (
          <ul className="hp-coll-list">
            {entry.contacts.map((c) => (
              <li key={c.id}>
                <span className="hp-coll-grow">
                  {channel(c)}
                  {c.stage && <span className="hp-coll-sub">{t(stageLabelKey(c.stage))}</span>}
                </span>
                <span className="hp-muted">{formatInstant(c.at, language)}</span>
              </li>
            ))}
          </ul>
        )}
      </Unfold>
    </div>
  );
}

function CollectionFileSection({ profile, customerId, customerName, entry, owner, onPane, tp }: { profile: HostedProfile; customerId: string; customerName: string; entry: CollectionCurrency; owner: boolean; onPane: (pane: ChasePane) => void; tp: ReturnType<typeof useTp> }) {
  const { t, language, direction } = useLanguage();
  const rtl = direction === 'rtl';
  const online = useOnline();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const { closeFile } = useCollectionActions(profile.id);
  const policy = useCollectionPolicy(profile.id, true);
  const { open: asking, ask, cancel: cancelConfirm, close: closeConfirm, triggerRef } = useConfirmStep();
  const file = entry.case;
  const sent = entry.sequence?.stepsSent ?? [];
  const prelegalSent = sent.find((s) => s.stage === 'prelegal');
  // Folded until the final reminder went out.
  const [shown, setShown] = useState(() => !!file.ready || sent.some((s) => s.stage === 'final' || s.stage === 'prelegal'));
  const checklist = file.checklist ?? [];
  const missing = checklist.filter((c) => c.state === 'missing').length;
  const evidence = file.evidence ?? [];
  const min = policy.data?.case?.minAttempts ?? 3;
  // The pre-legal notice counts once its pay-by days have passed: until then the row names that day.
  const payBy = policy.data?.stages?.find((s) => s.key === 'prelegal')?.deadlineDays;
  const readyOn = prelegalSent && payBy ? new Date(Date.parse(`${prelegalSent.on}T00:00:00Z`) + payBy * 86_400_000).toISOString().slice(0, 10) : null;
  const waitsUntil = readyOn && readyOn > todayInZone(profile.timezone) ? readyOn : null;
  const { currency } = entry;

  const openEvidence = async (paper: CollectionEvidence) => {
    try {
      const { url } = await api.collectionEvidenceFile(profile.id, customerId, currency, paper.id);
      await downloadNavigator.open(url, paper.file.name);
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
    }
  };

  // As Stop: the server has no un-close, so the write waits for the toast to go.
  const close = () => {
    closeConfirm();
    const key = collectionKey(profile.id, customerId);
    queryClient.setQueryData<CustomerCollections>(key, (data) => data && { ...data, currencies: data.currencies.map((c) => (c.currency === currency ? { ...c, sequence: null, case: { ...c.case, actedAt: new Date().toISOString() } } : c)) });
    showToast(t('hosted.collections.toastClosed'), {
      tone: 'info',
      motion: 'undo',
      action: { label: t('hosted.remind.undo'), onAction: () => void queryClient.invalidateQueries({ queryKey: key }) },
      onClose: () => closeFile.mutate({ customerId, currency }),
    });
  };

  const attachButton = (kind: CollectionEvidenceKind) =>
    owner && (
      <Button type="button" variant="ghost" size="sm" onClick={() => onPane({ kind: 'attach', evidence: kind })} disabled={!online}>
        <AttachIcon size={20} />
        {t('hosted.collections.attach')}
      </Button>
    );

  const paperOf = (kind: CollectionEvidenceKind) => evidence.filter((e) => e.kind === kind);
  const paperLinks = (kind: CollectionEvidenceKind) =>
    paperOf(kind).map((p) => (
      <Button key={p.id} type="button" variant="ghost" size="sm" onClick={() => void openEvidence(p)} disabled={!p.file.ready}>
        <bdi dir="auto">{p.file.name}</bdi>
      </Button>
    ));

  const sourceIcon = (source: string | null | undefined) => {
    if (source === 'quote') return rtl ? <QuoteRtlIcon size={16} /> : <QuoteIcon size={16} />;
    if (source === 'agreement') return rtl ? <SignatureRtlIcon size={16} /> : <SignatureIcon size={16} />;
    if (source === 'document') return <TaxInvoiceIcon size={16} />;
    return null;
  };

  const titles = { agreement: 'fAgreement', service_proof: 'fProof', attempts: 'fAttempts', prelegal: 'fWarning' } as const;

  return (
    <div data-testid="chase-file">
      <button type="button" className="hp-coll-fold" aria-expanded={shown} onClick={() => setShown((v) => !v)}>
        <CollectionFileIcon size={20} />
        {t('hosted.collections.fileTitle')} · {missing === 0 ? t('hosted.collections.fileReady') : tp('hosted.collections.missingN', missing)} <span aria-hidden="true">{shown ? '▴' : '▾'}</span>
      </button>
      <Unfold open={shown}>
        <ul className="hp-coll-list">
          {checklist.map((item) => (
            <li key={item.item} data-state={item.state}>
              <span aria-hidden="true">{item.state === 'met' ? <CheckIcon size={20} /> : item.item === 'prelegal' && prelegalSent ? <PendingIcon size={20} /> : item.item === 'prelegal' ? rtl ? <PreLegalNoticeRtlIcon size={20} /> : <PreLegalNoticeIcon size={20} /> : '·'}</span>
              <span className="hp-coll-grow">
                {t(`hosted.collections.${titles[item.item]}`)}
                <span className="hp-coll-sub">
                  {sourceIcon(item.source)}
                  {item.item === 'attempts' && (item.state === 'met' ? tp('hosted.collections.contactsN', entry.attempts) : t('hosted.collections.ofThree', { count: entry.attempts, min }))}
                  {item.item === 'prelegal' && (prelegalSent ? t('hosted.collections.sentX', { day: formatDay(prelegalSent.on, language) }) : t('hosted.collections.notSent'))}
                  {item.item === 'prelegal' && item.state === 'missing' && waitsUntil && ` · ${t('hosted.collections.readyFrom', { day: formatDay(waitsUntil, language) })}`}
                </span>
                {item.item === 'agreement' && paperLinks('AGREEMENT')}
                {item.item === 'service_proof' && paperLinks('SERVICE_PROOF')}
              </span>
              {item.state === 'missing' && item.item === 'agreement' && attachButton('AGREEMENT')}
              {item.state === 'missing' && item.item === 'service_proof' && attachButton('SERVICE_PROOF')}
            </li>
          ))}
          {(prelegalSent || paperOf('POSTAL_RECEIPT').length > 0) && (
            <li>
              <span aria-hidden="true">
                <RegisteredMailIcon size={20} />
              </span>
              <span className="hp-coll-grow">
                {t('hosted.collections.postal')}
                {paperLinks('POSTAL_RECEIPT')}
              </span>
              {paperOf('POSTAL_RECEIPT').length === 0 && attachButton('POSTAL_RECEIPT')}
            </li>
          )}
          {[...paperOf('CORRESPONDENCE'), ...paperOf('OTHER')].map((p) => (
            <li key={p.id}>
              <span className="hp-coll-grow">
                {t('hosted.collections.otherPaper')}
                <Button type="button" variant="ghost" size="sm" onClick={() => void openEvidence(p)} disabled={!p.file.ready}>
                  <bdi dir="auto">{p.file.name}</bdi>
                </Button>
              </span>
            </li>
          ))}
        </ul>
        {file.lastExportedAt && <p className="hp-muted">{t('hosted.collections.downloaded', { when: formatInstant(file.lastExportedAt, language) })}</p>}
        {owner &&
          (asking ? (
            <InPlaceConfirm message={t('hosted.collections.closeAsk', { name: customerName })} cancelLabel={t('common.cancel')} confirmLabel={t('hosted.collections.closeFile')} onCancel={cancelConfirm} onConfirm={close} />
          ) : (
            <div className="hp-coll-actions">
              <Button type="button" variant={file.ready ? 'primary' : 'secondary'} size="sm" onClick={() => onPane({ kind: 'export' })} disabled={!online} data-testid="chase-download">
                <DownloadIcon size={20} />
                {t('hosted.collections.download')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onPane({ kind: 'attach', evidence: 'OTHER' })} disabled={!online}>
                <AttachIcon size={20} />
                {t('hosted.collections.addPaper')}
              </Button>
              <Button ref={triggerRef} type="button" variant="ghost" size="sm" onClick={ask} disabled={!online}>
                {t('hosted.collections.closeFile')}
              </Button>
            </div>
          ))}
      </Unfold>
    </div>
  );
}
