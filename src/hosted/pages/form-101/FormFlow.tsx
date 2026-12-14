import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Stepper } from '../../../components/ui/Stepper';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { ErrorIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { putToSignedUrl } from '../../data/receiptUpload';
import { form101Api, problemOf, type Form101Part, type Form101Problem, type Form101View } from './form101Api';
import { DeclarationStep } from './steps/DeclarationStep';
import { StepScreen } from './steps/StepScreen';
import { CARRY_OF_STEP, firstOpenStep, stepName } from './form101Flow';
import type { SlotState } from './steps/AttachmentRows';
import { ResultScreen } from './ResultScreen';
import { guestFileProblem, mimeOf } from '../upload-link/uploadLinkRules';
import type { useForm101Session } from './useForm101Session';
import {
  FORM_101_FIELDS,
  PART_KEY,
  STEP_LETTER,
  STEP_PARTS,
  attachmentSet,
  attachmentSlots,
  contextFor,
  problemsOf,
  prune,
  setAt,
  stepsFor,
  validate,
  type Form101Data,
  type StepId,
} from './form101Rules';

type Session = ReturnType<typeof useForm101Session>;
type Versions = Awaited<ReturnType<typeof form101Api.versions>>['data']['versions'];

/** A forced value the table pins (part ה for someone with no Israeli ID is "I have other income"): set, never asked. */
function applyForced(data: Form101Data, taxYear: number): Form101Data {
  let next = data;
  const ctx = contextFor(taxYear, new Set());
  for (const spec of FORM_101_FIELDS) {
    if (!spec.only || spec.key === 'declaration.accepted' || spec.key.includes('[]')) continue;
    if (spec.only.when(next, ctx, 0)) next = setAt(next, spec.key, spec.only.value);
  }
  return next;
}

/**
 * MUT-1904 (ux.md §4 E2–E4): the signed-in form. The server holds the draft; this page holds the person's typing and
 * saves each part when a field is left and again on Continue, so interruptions lose nothing and nothing is kept in the
 * browser. The rules table decides what is drawn and what is missing; the server stays authoritative.
 */
export function FormFlow({ employerName, session, onDead }: { employerName: string; session: Session; onDead: () => void }) {
  const { t, language } = useLanguage();
  const [view, setView] = useState<Form101View | null>(null);
  const [data, setData] = useState<Form101Data>({});
  const [versions, setVersions] = useState<Versions>([]);
  const [wanted, setStep] = useState<StepId>('B');
  const [reached, setReached] = useState<ReadonlySet<StepId>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [problem, setProblem] = useState<Form101Problem | null>(null);
  const [busy, setBusy] = useState<'save' | 'send' | 'download' | null>(null);
  const [slotStates, setSlotStates] = useState<Record<string, SlotState>>({});
  const [tick, setTick] = useState(false);
  const [password, setPassword] = useState('');
  const [declAttempted, setDeclAttempted] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [loadFailed, setLoadFailed] = useState<Form101Problem | null>(null);
  const dirty = useRef(new Set<Form101Part>());
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const latestData = useRef<Form101Data>({});
  const container = useRef<HTMLDivElement>(null);
  const [now] = useState(() => new Date());

  const adopt = useCallback((next: Form101View, keepStep = false) => {
    setView(next);
    const incoming = applyForced(next.data as Form101Data, next.version.taxYear);
    latestData.current = incoming;
    setData(incoming);
    dirty.current.clear();
    if (!keepStep) setStep('B');
  }, []);

  const load = useCallback(async () => {
    setLoadFailed(null);
    try {
      const next = await session.run((s) => form101Api.draft(s));
      adopt(next);
      if (next.version.status !== 'DRAFT') setVersions((await session.run((s) => form101Api.versions(s))).versions);
      else setStep(firstOpenStep(next));
    } catch (failure) {
      const { problem: p } = problemOf(failure);
      if (p === 'dead') onDead();
      else if (p !== 'session') setLoadFailed(p);
    }
  }, [adopt, onDead, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const taxYear = view?.version.taxYear ?? 0;
  const attachments = useMemo(() => attachmentSet(view?.attachments ?? []), [view]);
  const ctx = useMemo(() => contextFor(taxYear, attachments), [taxYear, attachments]);
  const steps = useMemo(() => stepsFor(data), [data]);

  // A changed answer in ב can hide the step the person is on; the rail updates in place and the screen moves to its neighbour.
  const step: StepId = steps.includes(wanted) ? wanted : (steps[Math.min(1, steps.length - 1)] ?? 'B');

  /** One save at a time, in order; a failed save leaves the part dirty so the next action retries it. */
  const flush = useCallback((): Promise<boolean> => {
    saving.current = saving.current.then(async () => {
      for (const part of [...dirty.current]) {
        const key = PART_KEY[part];
        const raw = (latestData.current as Record<string, unknown>)[key];
        const value = part === 'C' ? (raw ?? []) : (raw ?? {});
        try {
          const next = await session.run((s) => form101Api.savePart(s, part, value));
          dirty.current.delete(part);
          setView((current) => (current ? { ...current, version: next.version, attachments: next.attachments, reusableKinds: next.reusableKinds, applicableParts: next.applicableParts } : next));
        } catch (failure) {
          const { problem: p } = problemOf(failure);
          setProblem(p);
          if (p === 'dead') onDead();
          return false;
        }
      }
      return true;
    });
    return saving.current;
  }, [onDead, session]);

  const edit = (path: string, value: unknown, part?: Form101Part) => {
    const next = applyForced(prune(setAt(latestData.current, path, value), ctx), taxYear);
    latestData.current = next;
    setData(next);
    markDirty(path, part);
    setProblem(null);
  };

  function markDirty(path: string, part?: Form101Part) {
    const root = path.split(/[.[]/)[0]!;
    const found = part ?? (Object.entries(PART_KEY).find(([, key]) => key === root)?.[0] as Form101Part | undefined);
    if (found) dirty.current.add(found);
    // Changing ב can change what ג, ו and ח hold (the table drops what it now forbids): save them too.
    if (found === 'B') for (const p of ['C', 'F', 'H'] as const) if (hasValue(latestData.current, p)) dirty.current.add(p);
  }

  const editRows = (parent: string, rows: Array<Record<string, unknown>>) => {
    const next = applyForced(prune(setAt(latestData.current, parent, rows.length === 0 ? undefined : rows), ctx), taxYear);
    latestData.current = next;
    setData(next);
    markDirty(parent);
    // An empty list is still a list the server must hear (part ג is confirmed empty).
    if (parent === 'children') dirty.current.add('C');
  };

  // ---- attachments ----------------------------------------------------------------------------------------------------
  const setSlot = (key: string, state: SlotState) => setSlotStates((current) => ({ ...current, [key]: state }));

  async function pickFile(slot: { kind: string; row: number | null; key: string }, file: File | undefined) {
    if (!file) return;
    const early = guestFileProblem(file);
    if (early) return setSlot(slot.key, early);
    setSlot(slot.key, 'uploading');
    try {
      const started = await session.run((s) => form101Api.startAttachment(s, { kind: slot.kind as 'ID_CARD', row: slot.row, filename: file.name, mimeType: mimeOf(file) as 'application/pdf', sizeBytes: file.size }));
      await putToSignedUrl(started.upload.url, started.upload.headers, file);
      setSlot(slot.key, 'checking');
      const next = await session.run((s) => form101Api.completeAttachment(s, { kind: slot.kind as 'ID_CARD', row: slot.row, fileId: started.fileId }));
      setView((current) => (current ? { ...current, attachments: next.attachments, reusableKinds: next.reusableKinds, version: next.version } : next));
      setSlot(slot.key, undefined);
    } catch (failure) {
      if (problemOf(failure).problem === 'dead') onDead();
      setSlot(slot.key, 'failed');
    }
  }

  async function reuse(kind: string) {
    try {
      const next = await session.run((s) => form101Api.reuseAttachment(s, kind as 'ID_CARD'));
      setView((current) => (current ? { ...current, attachments: next.attachments, reusableKinds: next.reusableKinds } : next));
    } catch (failure) {
      setProblem(problemOf(failure).problem);
    }
  }

  // ---- stepping ---------------------------------------------------------------------------------------------------------
  const parts = STEP_PARTS[step];
  const result = useMemo(() => validate(data, ctx), [data, ctx]);
  const found = useMemo(() => problemsOf(result, parts), [result, parts]);
  const shown = attempted ? found : { missing: [], invalid: [], forbidden: [], attachmentsMissing: [], groups: [] };
  const slots = useMemo(() => attachmentSlots(parts, data, ctx), [parts, data, ctx]);
  const hasGaps = found.missing.length + found.invalid.length + found.groups.length + found.attachmentsMissing.length > 0;

  function focusFirstProblem() {
    queueMicrotask(() => {
      const target = container.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-state="missing"] button');
      target?.scrollIntoView?.({ block: 'center' });
      target?.focus();
    });
  }

  async function advance() {
    setAttempted(true);
    if (hasGaps) {
      focusFirstProblem();
      return;
    }
    setBusy('save');
    setProblem(null);
    try {
      if (!(await flush())) return;
      const carry = CARRY_OF_STEP[step];
      if (carry && view?.version.carriedParts.includes(carry) && !view.version.confirmedParts.includes(carry)) {
        const next = await session.run((s) => form101Api.confirmPart(s, carry));
        setView((current) => (current ? { ...current, version: next.version } : next));
      }
      setReached((current) => new Set([...current, step]));
      setAttempted(false);
      const at = steps.indexOf(step);
      setStep(steps[at + 1] ?? 'J');
      setSlotStates({});
    } catch (failure) {
      setProblem(problemOf(failure).problem);
    } finally {
      setBusy(null);
    }
  }

  async function goTo(target: StepId) {
    if (!(await flush())) return;
    setAttempted(false);
    setStep(target);
  }

  // ---- the declaration -----------------------------------------------------------------------------------------------------
  async function send() {
    setDeclAttempted(true);
    if (!tick || !password) return;
    // The whole form, as the server will check it: the first step with a gap takes the person back.
    const full = validate({ ...data, declaration: { accepted: true } }, contextFor(taxYear, attachments, 'lock'));
    for (const target of steps.filter((s) => s !== 'J')) {
      const own = problemsOf(full, STEP_PARTS[target]);
      if (own.missing.length + own.invalid.length + own.groups.length + own.attachmentsMissing.length > 0) {
        setAttempted(true);
        setStep(target);
        setProblem('incomplete');
        return;
      }
    }
    setBusy('send');
    setProblem(null);
    try {
      if (!(await flush())) return;
      const locked = await session.run((s) => form101Api.lock(s, { password, declarationAccepted: true, locale: language }));
      setView(locked);
      setVersions((await session.run((s) => form101Api.versions(s))).versions);
      setJustSent(true);
      setPassword('');
    } catch (failure) {
      const { problem: p } = problemOf(failure);
      setProblem(p);
      if (p === 'dead') onDead();
    } finally {
      setBusy(null);
    }
  }

  async function download(versionId: string) {
    setBusy('download');
    setProblem(null);
    try {
      const link = await session.run((s) => form101Api.download(s, versionId));
      const a = document.createElement('a');
      a.href = link.url;
      a.download = link.filename;
      a.rel = 'noopener';
      a.click();
    } catch (failure) {
      setProblem(problemOf(failure).problem === 'offline' ? 'offline' : 'failed');
    } finally {
      setBusy(null);
    }
  }

  async function newVersion() {
    setBusy('save');
    try {
      const next = await session.run((s) => form101Api.newVersion(s));
      adopt(next);
      setReached(new Set());
      setJustSent(false);
      setTick(false);
      setStep(firstOpenStep(next));
    } catch (failure) {
      setProblem(problemOf(failure).problem);
    } finally {
      setBusy(null);
    }
  }

  const problemLine = problem && problem !== 'incomplete' ? t(`hosted.form101.problem.${problem}`) : null;

  if (loadFailed) {
    return (
      <section className="hp-guest-dead" role="alert">
        <h1>{t(`hosted.form101.problem.${loadFailed}`)}</h1>
        <Button variant="primary" onClick={() => void load()}>{t('hosted.form101.retry')}</Button>
      </section>
    );
  }
  if (!view) {
    return (
      <div className="loading loading--section">
        <BrandLoader size={40} label={t('hosted.form101.loading')} />
      </div>
    );
  }

  if (view.version.status !== 'DRAFT') {
    const latest = versions.find((v) => v.id === view.version.id) ?? {
      id: view.version.id,
      versionNo: view.version.versionNo,
      status: view.version.status,
      lockedAt: view.version.lockedAt,
      acceptedAt: view.version.acceptedAt,
      rejectedAt: view.version.rejectedAt,
      rejectedReason: view.version.rejectedReason,
    };
    const started = new Date().getFullYear() >= taxYear;
    const defective = started && !versions.some((v) => v.status === 'ACCEPTED') && latest.status !== 'ACCEPTED';
    return <ResultScreen taxYear={taxYear} latest={latest} versions={versions} defective={defective} justSent={justSent} language={language} t={t} busy={busy === 'download' || busy === 'save'} problemLine={problemLine} onDownload={(id) => void download(id)} onNewVersion={() => void newVersion()} />;
  }

  const stepMeta = steps.map((id) => ({ id, label: stepName(id, t), reference: STEP_LETTER[id] }));
  const position = steps.indexOf(step) + 1;
  const carry = CARRY_OF_STEP[step];
  const carried = Boolean(carry && view.version.carriedParts.includes(carry));
  const confirmed = Boolean(carry && view.version.confirmedParts.includes(carry));
  const primaryLabel = carried && !confirmed ? 'hosted.form101.confirmContinue' : 'hosted.form101.continue';

  return (
    <div className="f101-flow" ref={container}>
      <Stepper steps={stepMeta} current={step} done={reached} onSelect={(id) => void goTo(id as StepId)} railLabel={t('hosted.form101.rail')} counter={t('hosted.form101.stepOf', { n: position, total: steps.length })} doneLabel={t('hosted.form101.done')} />
      <div className="f101-body">
        {problem === 'incomplete' && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{t('hosted.form101.fillRequired')}</span>
          </div>
        )}
        {attempted && hasGaps && problem !== 'incomplete' && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{found.attachmentsMissing.length > 0 && found.missing.length + found.invalid.length + found.groups.length === 0 ? t('hosted.form101.attachRequired') : t('hosted.form101.fillRequired')}</span>
          </div>
        )}
        {step === 'J' ? (
          <DeclarationStep
            employerName={employerName}
            data={data}
            ctx={ctx}
            steps={steps}
            language={language}
            t={t}
            now={now}
            tick={tick}
            password={password}
            tickError={declAttempted && !tick}
            passwordError={declAttempted && !password ? t('hosted.form101.required') : null}
            busy={busy === 'send'}
            problemLine={problemLine}
            onTick={setTick}
            onPassword={setPassword}
            onEdit={(target) => void goTo(target)}
            onSend={() => void send()}
            onRetry={() => void send()}
          />
        ) : (
          <>
            <StepScreen
              step={step}
              data={data}
              ctx={ctx}
              problems={{ missing: new Set(shown.missing), invalid: new Set(shown.invalid) }}
              groupProblems={shown.groups}
              language={language}
              t={t}
              carried={carried}
              carriedYear={taxYear - 1}
              slots={slots}
              attached={attachments}
              reusable={new Set(view.reusableKinds)}
              slotStates={slotStates}
              missingSlots={new Set(shown.attachmentsMissing)}
              onChange={(path, value) => edit(path, value)}
              onRows={editRows}
              onBlur={() => void flush()}
              onPick={(slot, file) => void pickFile(slot, file)}
              onReuse={(kind) => void reuse(kind)}
            />
            {problemLine && (
              <p className="hp-field-error" role="alert">
                {problemLine}
                {' '}
                <button type="button" className="hp-link-button" onClick={() => void advance()}>{t('hosted.form101.retry')}</button>
              </p>
            )}
            <div className="f101-actions">
              {steps.indexOf(step) > 0 && (
                <Button variant="ghost" size="lg" disabled={busy !== null} onClick={() => void goTo(steps[steps.indexOf(step) - 1]!)}>{t('hosted.form101.back')}</Button>
              )}
              <Button variant="primary" size="lg" isLoading={busy === 'save'} keepLabelWhileLoading onClick={() => void advance()}>
                {t(problem === 'offline' ? 'hosted.form101.problem.offline' : primaryLabel)}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function hasValue(data: Form101Data, part: 'C' | 'F' | 'H'): boolean {
  return (data as Record<string, unknown>)[PART_KEY[part]] !== undefined;
}
