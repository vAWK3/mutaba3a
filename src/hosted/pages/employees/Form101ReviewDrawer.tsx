import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { ErrorIcon, DownloadIcon, UploadIcon, SignatureIcon, SignatureRtlIcon } from '../../../components/icons/generated';
import { useLanguage, useOptionalDirection } from '../../../lib/i18n/core';
import { api, type PayrollDoor } from '../../api/client';
import { trackForm101 } from '../../analytics/portalAnalytics';
import { Drawer } from '../../components/Drawer';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useDecideForm101, useForm101Review } from '../../data/form101Queries';
import { openPayrollDownload } from '../../data/payrollQueries';
import { clock, longDay } from '../form-101/form101Format';
import { attachmentLabel } from '../form-101/form101Labels';
import { stepName } from '../form-101/form101Flow';
import { STEP_LETTER, stepsFor, type Form101Data } from '../form-101/form101Rules';
import { RenderedPart } from '../form-101/steps/RenderedPart';
import { contextFor } from '../form-101/form101Rules';
import { signRefusalOf, signedFileProblem, type SignRefusal } from './form101Rules';

/**
 * MUT-1905 (ux.md E6 S15): one sent Form 101, the form on one side and the review on the other (a wide drawer; the form
 * stacks on top on a phone). Attachments open (audited) and carry a "Checked" tick. Reject confirms in place with a
 * required reason (the employee is told at once; that cannot be taken back). Accept: U (the live adapter here: download
 * the locked PDF, sign it with your own certificate, upload it) or A («Accept and sign» in the app), by `signing`. An
 * older, rejected or accepted version opens read-only.
 */
export function Form101ReviewDrawer({ door, employeeId, versionId, writable, onClose }: { door: PayrollDoor; employeeId: string; versionId: string; writable: boolean; onClose: () => void }) {
  const { t, language } = useLanguage();
  const query = useForm101Review(door, employeeId, versionId, false);
  const review = query.data;
  const opened = useRef(false);
  useEffect(() => {
    if (review && !opened.current) {
      opened.current = true;
      trackForm101('form101_review_opened', { tax_year: review.version.taxYear });
    }
  }, [review]);

  const title = review ? t('hosted.employees.form101.reviewTitle', { year: review.version.taxYear, n: review.version.versionNo }) : t('hosted.employees.form101.partTab');
  const waiting = review?.version.status === 'EMPLOYEE_SIGNED';
  return (
    <Drawer title={title} size="wide" onClose={onClose} closeLabel={t('hosted.employees.close')} readOnly={!writable}>
      {query.isError ? (
        <Unreachable onRetry={() => void query.refetch()} />
      ) : !review ? (
        <Skeleton />
      ) : (
        <div className="hp-receipt-review hp-f101-review">
          <div className="hp-f101-form">
            {stepsFor(review.data as Form101Data).filter((s) => s !== 'J').map((step) => (
              <article key={step} className="f101-render-part">
                <header><h3>{stepName(step, t)} <span className="f101-step-ref" lang="he">{STEP_LETTER[step]}</span></h3></header>
                <RenderedPart step={step} data={review.data as Form101Data} ctx={contextFor(review.version.taxYear, new Set())} language={language} />
              </article>
            ))}
          </div>
          <div className="hp-f101-pane">
            <Attachments door={door} employeeId={employeeId} versionId={versionId} items={review.attachments} />
            {waiting && writable ? (
              <Decision door={door} employeeId={employeeId} versionId={versionId} signing={review.signing} onDone={onClose} />
            ) : (
              <Outcome version={review.version} language={language} />
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function Attachments({ door, employeeId, versionId, items }: { door: PayrollDoor; employeeId: string; versionId: string; items: ReadonlyArray<{ id: string; kind: string; row: number | null }> }) {
  const { t, language } = useLanguage();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState(false);
  if (items.length === 0) return null;
  return (
    <section aria-label={t('hosted.employees.form101.attachments')}>
      <h3>{t('hosted.employees.form101.attachments')}</h3>
      <ul className="hp-f101-attachments">
        {items.map((a) => (
          <li key={a.id}>
            <button type="button" className="hp-link-button" onClick={() => void openPayrollDownload(() => api.form101AttachmentDownload(door, employeeId, versionId, a.id)).catch(() => setProblem(true))}>
              {attachmentLabel(a.kind, language)}{a.row === null ? '' : ` ${a.row + 1}`}
            </button>
            <label className="f101-check">
              <input type="checkbox" checked={checked.has(a.id)} onChange={(e) => setChecked((c) => { const n = new Set(c); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} />
              <span>{t('hosted.employees.form101.checked')}</span>
            </label>
          </li>
        ))}
      </ul>
      {problem && <p className="hp-field-error" role="alert">{t('hosted.employees.errors.unreachable')}</p>}
    </section>
  );
}

function Outcome({ version, language }: { version: { status: string; acceptedAt: string | null; signedAt: string | null; rejectedReason: string | null }; language: 'ar' | 'en' | 'he' }) {
  const { t } = useLanguage();
  const Signature = useOptionalDirection() === 'rtl' ? SignatureRtlIcon : SignatureIcon;
  const at = version.signedAt ?? version.acceptedAt;
  if (version.status === 'ACCEPTED' && at) return <p className="hp-f101-outcome"><Signature size={16} /> {t('hosted.employees.form101.acceptedAt', { date: longDay(at, language), time: clock(at, language) })}</p>;
  if (version.status === 'REJECTED') return <p className="hp-f101-outcome" dir="auto">{t('hosted.employees.form101.rejected')}{version.rejectedReason ? `: ${version.rejectedReason}` : ''}</p>;
  return null;
}

function Decision({ door, employeeId, versionId, signing, onDone }: { door: PayrollDoor; employeeId: string; versionId: string; signing: 'upload' | 'inApp'; onDone: () => void }) {
  const { t, language } = useLanguage();
  const decide = useDecideForm101(door, employeeId, versionId);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [refusal, setRefusal] = useState<SignRefusal | null>(null);
  const [done, setDone] = useState<{ at: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function finish(run: () => Promise<{ signedAt: string | null; acceptedAt: string | null }>) {
    setRefusal(null);
    try {
      const out = await run();
      setDone({ at: out.signedAt ?? out.acceptedAt ?? new Date().toISOString() });
      setTimeout(onDone, 1500);
    } catch (failure) {
      setRefusal(signRefusalOf(failure));
    }
  }

  function upload(file: File | undefined) {
    if (!file) return;
    const early = signedFileProblem(file);
    if (early) return setRefusal(early);
    void finish(() => decide.signed.mutateAsync(file));
  }

  async function rejectNow() {
    if (!reason.trim()) return setReasonMissing(true);
    try {
      await decide.reject.mutateAsync(reason.trim());
      onDone();
    } catch (failure) {
      setRefusal(signRefusalOf(failure));
    }
  }

  if (done) return <p className="hp-f101-outcome" role="status">{t('hosted.employees.form101.acceptedAt', { date: longDay(done.at, language), time: clock(done.at, language) })}</p>;
  const busy = decide.signed.isPending || decide.accept.isPending;
  return (
    <section className="hp-f101-decision">
      {refusal && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(`hosted.employees.form101.sign.${refusal}`)}</span>
        </div>
      )}
      {rejecting ? (
        <InPlaceConfirm message={t('hosted.employees.form101.rejectConfirm')} cancelLabel={t('hosted.employees.form101.back')} confirmLabel={t('hosted.employees.form101.reject')} busy={decide.reject.isPending} onCancel={() => setRejecting(false)} onConfirm={() => void rejectNow()}>
          <Input label={t('hosted.employees.form101.rejectReason')} dir="auto" value={reason} error={reasonMissing && !reason.trim() ? t('hosted.employees.form101.rejectReasonMissing') : undefined} onChange={(e) => setReason(e.target.value)} />
        </InPlaceConfirm>
      ) : signing === 'upload' ? (
        <>
          <Button variant="primary" onClick={() => void openPayrollDownload(() => api.form101Pdf(door, employeeId, versionId, 'to-sign')).catch(() => setRefusal('failed'))}>
            <DownloadIcon size={16} /> {t('hosted.employees.form101.downloadToSign')}
          </Button>
          <input ref={input} type="file" hidden accept="application/pdf,.pdf" aria-label={t('hosted.employees.form101.uploadSigned')} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          <div
            className={`hp-f101-drop${dragging ? ' hp-f101-drop--on' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files[0]); }}
          >
            {busy ? <span role="status">{t('hosted.employees.form101.checking')}</span> : <Button variant="secondary" onClick={() => input.current?.click()}><UploadIcon size={16} /> {t('hosted.employees.form101.uploadSigned')}</Button>}
          </div>
        </>
      ) : (
        <Button variant="primary" isLoading={busy} keepLabelWhileLoading onClick={() => void finish(() => decide.accept.mutateAsync())}>
          {t(busy ? 'hosted.employees.form101.signing' : 'hosted.employees.form101.acceptSign')}
        </Button>
      )}
      {!rejecting && <Button variant="ghost" onClick={() => setRejecting(true)}>{t('hosted.employees.form101.reject')}</Button>}
    </section>
  );
}
