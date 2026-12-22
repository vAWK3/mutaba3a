import { useId, useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { CheckIcon, MissingIcon, PauseIcon } from '../../../components/icons/generated';
import { api, ApiError, type CollectionCurrency, type CollectionEvidenceKind, type CollectionPolicy, type Currency, type HostedProfile, type PauseCollectionRequest } from '../../api/client';
import { collectionKey, useCollectionActions, useCollectionPolicy, useSaveCollectionPolicy } from '../../data/collectionQueries';
import { stageLabelKey } from '../../data/collectionRules';
import { saveBlobAs } from '../../data/download';
import { useOnline } from '../../data/useOnline';
import { formatDay, todayInZone } from '../../format/dates';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '../Toast';
import { RowSwitch } from '../YouRows';
import { PaneFooter } from './PaneFooter';

/** MUT-2324 (epic MUT-2321): the chase drawer's panes: pause, log a contact, attach, download, and the steps for every customer. */

export interface PaneProps {
  profile: HostedProfile;
  customerId: string;
  customerName: string;
  currency: Currency;
  /** Back to where the pane was opened from. */
  onDone: () => void;
}

const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const DATE_CHIP_DAYS = [3, 7, 14, 30] as const;

function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  return (
    <div className="hp-coll-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <Button key={o.value} type="button" size="sm" variant={value === o.value ? 'primary' : 'secondary'} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </Button>
      ))}
    </div>
  );
}

function DateChips({ label, today, value, onChange }: { label: string; today: string; value: string | null; onChange: (day: string) => void }) {
  const { language } = useLanguage();
  return <Chips label={label} options={DATE_CHIP_DAYS.map((d) => addDays(today, d)).map((day) => ({ value: day, label: formatDay(day, language) }))} value={value} onChange={onChange} />;
}

function Footer({ onCancel, children }: { onCancel: () => void; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <PaneFooter>
      <div className="drawer-footer-right">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        {children}
      </div>
    </PaneFooter>
  );
}

function Offline() {
  const { t } = useLanguage();
  return (
    <p className="hp-banner hp-banner-info" role="status">
      {t('hosted.collections.needsConn')}
    </p>
  );
}

function useFail() {
  const { t } = useLanguage();
  const showToast = useToast();
  return (error: unknown) => showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
}

export function PausePane({ profile, customerId, customerName, currency, onDone }: PaneProps) {
  const { t } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const fail = useFail();
  const queryClient = useQueryClient();
  const { pause, resume, stop } = useCollectionActions(profile.id);
  const [reason, setReason] = useState<PauseCollectionRequest['reason'] | null>(null);
  const [promisedOn, setPromisedOn] = useState<string | null>(null);
  const today = todayInZone(profile.timezone);
  const undo = t('hosted.remind.undo');

  const doPause = () => {
    if (!reason) return;
    pause.mutate(
      { customerId, currency, body: { reason, ...(reason === 'PROMISED' && promisedOn ? { promisedOn } : {}) } },
      {
        onSuccess: () => {
          showToast(t('hosted.collections.toastPaused', { name: customerName }), { tone: 'info', motion: 'undo', action: { label: undo, onAction: () => resume.mutate({ customerId, currency }) } });
          onDone();
        },
        onError: fail,
      },
    );
  };

  // There is no un-stop on the server (a new start would forget the steps sent), so the write waits for the toast to go.
  const doStop = () => {
    const key = collectionKey(profile.id, customerId);
    queryClient.setQueryData<{ currencies: CollectionCurrency[] }>(key, (data) => data && { ...data, currencies: data.currencies.map((c) => (c.currency === currency ? { ...c, sequence: null } : c)) });
    showToast(t('hosted.collections.toastStopped', { name: customerName }), {
      tone: 'info',
      motion: 'undo',
      action: { label: undo, onAction: () => void queryClient.invalidateQueries({ queryKey: key }) },
      onClose: () => stop.mutate({ customerId, currency }),
    });
    onDone();
  };

  return (
    <div className="hp-coll-card" data-testid="chase-pause-pane">
      {!online && <Offline />}
      <Chips<PauseCollectionRequest['reason']>
        label={t('hosted.collections.pause')}
        options={(['PROMISED', 'DISPUTED', 'PAYMENT_PLAN', 'OTHER'] as const).map((value) => ({ value, label: t(`hosted.collections.reason.${value}`) }))}
        value={reason}
        onChange={setReason}
      />
      {reason === 'PROMISED' && <DateChips label={t('hosted.collections.reason.PROMISED')} today={today} value={promisedOn} onChange={setPromisedOn} />}
      <div>
        <Button type="button" variant="ghost" onClick={doStop} disabled={!online} data-testid="chase-stop">
          {t('hosted.collections.stopSteps', { name: customerName })}
        </Button>
      </div>
      <Footer onCancel={onDone}>
        <Button type="button" onClick={doPause} isLoading={pause.isPending} disabled={!online || !reason || (reason === 'PROMISED' && !promisedOn)} data-testid="chase-pause-save">
          <PauseIcon size={20} />
          {t('hosted.collections.pause')}
        </Button>
      </Footer>
    </div>
  );
}

type ContactKind = 'phone_call' | 'in_person' | 'letter';

export function LogPane({ profile, customerId, currency, onDone, stage }: PaneProps & { stage?: CollectionCurrency['contacts'][number]['stage'] }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const fail = useFail();
  const { log } = useCollectionActions(profile.id);
  const queryClient = useQueryClient();
  const today = todayInZone(profile.timezone);
  const [kind, setKind] = useState<ContactKind>('phone_call');
  const [on, setOn] = useState(today);
  const [promise, setPromise] = useState<'none' | 'promised'>('none');
  const [promisedOn, setPromisedOn] = useState<string | null>(null);

  const save = () => {
    log.mutate(
      { customerId, body: { currency, channel: kind, on, ...(kind === 'letter' ? { registered: true } : {}), ...(stage ? { stage } : {}), ...(promise === 'promised' && promisedOn ? { promisedOn } : {}) } },
      {
        onSuccess: (done) => {
          // Only today's contact can be undone.
          showToast(t('hosted.collections.toastLogged'), {
            tone: 'info',
            motion: 'undo',
            ...(on === today
              ? { action: { label: t('hosted.remind.undo'), onAction: () => void api.undoReminder(profile.id, done.id).then(() => queryClient.invalidateQueries({ queryKey: collectionKey(profile.id, customerId) })).catch(fail) } }
              : {}),
          });
          onDone();
        },
        onError: fail,
      },
    );
  };

  return (
    <div className="hp-coll-card" data-testid="chase-log-pane">
      {!online && <Offline />}
      {stage && <p className="hp-muted">{t(stageLabelKey(stage))}</p>}
      <Chips<ContactKind> label={t('hosted.collections.addContact')} options={(['phone_call', 'in_person', 'letter'] as const).map((value) => ({ value, label: t(`hosted.collections.kind.${value}`) }))} value={kind} onChange={setKind} />
      <Input type="date" label={t('hosted.collections.when')} value={on} min={addDays(today, -30)} max={today} onChange={(e) => setOn(e.target.value || today)} />
      <Chips<'none' | 'promised'>
        label={t('hosted.collections.promised')}
        options={[
          { value: 'none', label: t('hosted.collections.noPromise') },
          { value: 'promised', label: t('hosted.collections.promised') },
        ]}
        value={promise}
        onChange={setPromise}
      />
      {promise === 'promised' && <DateChips label={t('hosted.collections.promised')} today={today} value={promisedOn} onChange={setPromisedOn} />}
      <Footer onCancel={onDone}>
        <Button type="button" onClick={save} isLoading={log.isPending} disabled={!online || (promise === 'promised' && !promisedOn)} data-testid="chase-log-save">
          {t('common.save')}
        </Button>
      </Footer>
    </div>
  );
}

const EVIDENCE: readonly { value: CollectionEvidenceKind; key: string }[] = [
  { value: 'AGREEMENT', key: 'fAgreement' },
  { value: 'SERVICE_PROOF', key: 'fProof' },
  { value: 'POSTAL_RECEIPT', key: 'postal' },
  { value: 'OTHER', key: 'otherPaper' },
];

export function AttachPane({ profile, customerId, currency, onDone, initialKind }: PaneProps & { initialKind: CollectionEvidenceKind }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const fail = useFail();
  const ids = useId();
  const { attach } = useCollectionActions(profile.id);
  const [kind, setKind] = useState<CollectionEvidenceKind>(initialKind);
  const [file, setFile] = useState<File | null>(null);

  const save = () => {
    if (!file) return;
    attach.mutate(
      { customerId, currency, kind, file },
      {
        onSuccess: () => {
          showToast(t('hosted.collections.toastAttached'), { tone: 'info' });
          onDone();
        },
        onError: fail,
      },
    );
  };

  return (
    <div className="hp-coll-card" data-testid="chase-attach-pane">
      {!online && <Offline />}
      <Chips<CollectionEvidenceKind> label={t('hosted.collections.attach')} options={EVIDENCE.map((e) => ({ value: e.value, label: t(`hosted.collections.${e.key}`) }))} value={kind} onChange={setKind} />
      <label
        className="hp-coll-drop"
        htmlFor={`${ids}-file`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (online) setFile(e.dataTransfer.files[0] ?? null);
        }}
      >
        {file ? <bdi dir="auto">{file.name}</bdi> : t('hosted.collections.dropHere')}
        <input id={`${ids}-file`} type="file" className="sr-only" accept="application/pdf,image/*" disabled={!online} onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="chase-attach-input" />
      </label>
      <Footer onCancel={onDone}>
        <Button type="button" onClick={save} isLoading={attach.isPending} disabled={!online || !file}>
          {t('hosted.collections.attach')}
        </Button>
      </Footer>
    </div>
  );
}

const FILE_LANGUAGES = [
  { value: 'he', label: 'עברית' },
  { value: 'ar', label: 'العربية' },
  { value: 'en', label: 'English' },
] as const;

export function DownloadPane({ profile, customerId, currency, onDone, entry }: PaneProps & { entry: CollectionCurrency }) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const online = useOnline();
  const fail = useFail();
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<(typeof FILE_LANGUAGES)[number]['value']>('he');
  const [busy, setBusy] = useState(false);
  const checklist = entry.case.checklist ?? [];
  const met = (item: string) => checklist.find((c) => c.item === item)?.state === 'met';
  // As the ZIP is built: the summary, the statement, then each overdue entry's issued document.
  const rows: { key?: string; ok: boolean; label: ReactNode }[] = [
    { ok: true, label: t('hosted.collections.exSummary') },
    { ok: true, label: t('hosted.ledger.statement.title') },
    ...(entry.documents ?? []).map((d) => ({
      key: d.id,
      ok: true,
      label: (
        <>
          {t(`hosted.issue.types.${d.docType}`)} <bdi dir="ltr">{d.number}</bdi>
        </>
      ),
    })),
    { ok: met('agreement'), label: t('hosted.collections.fAgreement') },
    { ok: met('service_proof'), label: t('hosted.collections.fProof') },
    { ok: true, label: `${t('hosted.collections.log')} · ${tp('hosted.collections.contactsN', entry.attempts)}` },
    { ok: met('prelegal'), label: t('hosted.collections.fWarning') },
  ];

  const save = async () => {
    setBusy(true);
    try {
      saveBlobAs(await api.collectionCaseFile(profile.id, customerId, currency, language), 'collection-file.zip');
      showToast(t('hosted.collections.toastDownloaded'), { tone: 'info' });
      void queryClient.invalidateQueries({ queryKey: collectionKey(profile.id, customerId) });
      onDone();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hp-coll-card" data-testid="chase-download-pane">
      {!online && <Offline />}
      <ul className="hp-coll-list">
        {rows.map((row, i) => (
          <li key={row.key ?? i}>
            <span aria-hidden="true">{row.ok ? <CheckIcon size={20} /> : <MissingIcon size={20} />}</span>
            <span className="hp-coll-grow">{row.label}</span>
            {!row.ok && <span className="hp-muted">{tp('hosted.collections.missingN', 1)}</span>}
          </li>
        ))}
      </ul>
      <span className="hp-muted">{t('hosted.collections.fileLang')}</span>
      <SegmentedControl ariaLabel={t('hosted.collections.fileLang')} options={[...FILE_LANGUAGES]} value={language} onChange={setLanguage} />
      <Footer onCancel={onDone}>
        <Button type="button" onClick={() => void save()} isLoading={busy} disabled={!online} data-testid="chase-download-save">
          {t('hosted.collections.download')}
        </Button>
      </Footer>
    </div>
  );
}

export function SettingsPane({ profile, onDone }: { profile: HostedProfile; onDone: () => void }) {
  const { t } = useLanguage();
  const policy = useCollectionPolicy(profile.id, true);
  if (!policy.data) return <p className="hp-muted">{t('common.loading')}</p>;
  return <SettingsForm key={policy.data.version} profile={profile} policy={policy.data} onDone={onDone} />;
}

function SettingsForm({ profile, policy, onDone }: { profile: HostedProfile; policy: CollectionPolicy; onDone: () => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  const online = useOnline();
  const fail = useFail();
  const save = useSaveCollectionPolicy(profile.id);
  const [offsets, setOffsets] = useState(() => policy.stages.map((s) => s.offsetDays));
  const [autoStart, setAutoStart] = useState(policy.autoStart);
  const changed = offsets.some((d, i) => d !== policy.stages[i]!.offsetDays);

  // The steps stay in order: a day can't cross its neighbours.
  const step = (i: number, by: number) => {
    const next = offsets[i]! + by;
    if (next <= (offsets[i - 1] ?? -1) || next >= (offsets[i + 1] ?? 366)) return;
    setOffsets(offsets.map((d, at) => (at === i ? next : d)));
  };

  const submit = () =>
    save.mutate(
      { version: policy.version, body: { autoStart, stages: changed ? policy.stages.map((s, i) => ({ ...s, offsetDays: offsets[i]! })) : policy.custom ? policy.stages : null, minDaysBetweenSteps: policy.custom ? policy.minDaysBetweenSteps : null } },
      { onSuccess: onDone, onError: fail },
    );

  return (
    <div className="hp-coll-card" data-testid="chase-settings-pane">
      {!online && <Offline />}
      <ul className="hp-coll-list">
        {policy.stages.map((stage, i) => (
          <li key={stage.key}>
            <span className="hp-coll-grow">
              {t(stageLabelKey(stage.key))}
              <span className="hp-coll-sub">{tp('hosted.collections.afterDays', offsets[i]!)}</span>
            </span>
            <span className="hp-coll-stepper">
              <Button type="button" size="sm" variant="secondary" aria-label={`${t(stageLabelKey(stage.key))} −1`} onClick={() => step(i, -1)}>
                −
              </Button>
              <bdi>{offsets[i]}</bdi>
              <Button type="button" size="sm" variant="secondary" aria-label={`${t(stageLabelKey(stage.key))} +1`} onClick={() => step(i, 1)}>
                +
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <RowSwitch label={t('hosted.collections.autoStart')} on={autoStart} onToggle={() => setAutoStart((v) => !v)} />
      <Footer onCancel={onDone}>
        <Button type="button" onClick={submit} isLoading={save.isPending} disabled={!online}>
          {t('common.save')}
        </Button>
      </Footer>
    </div>
  );
}
