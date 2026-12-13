import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { SignatureIcon, SignatureRtlIcon } from '../../../components/icons/generated';
import { useOptionalDirection } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { EMPLOYEE_COPY_LINE_HE } from '../../../../server/src/payroll/form101/declaration-text';
import { Scene } from '../../components/Scene';
import type { Schemas } from '../../api/client';
import { EMPLOYEE_COPY_AID } from './form101Labels';
import { clock, longDay } from './form101Format';

type T = (key: string, vars?: Record<string, string | number>) => string;
type Version = Schemas['Form101VersionList']['versions'][number];

/**
 * MUT-1904 (ux.md §4 E4): what the employee sees after sending. Sent: the time, "waiting for your employer" (plain text,
 * no chip), the rule's Hebrew line verbatim with its aid beneath, Download copy. Accepted: "Accepted" (plain text), the
 * signing time, Download PDF, the versions list, "Update my details" (a new version, carried over, rule ב.2.י). Rejected:
 * the chip, the employer's reason (`dir="auto"`), "New version" (from the rejected data), Download rejected version.
 * Defective (the year has begun and has no accepted version) is one chip on the year, beside Sent and Rejected.
 */
export interface ResultProps {
  taxYear: number;
  latest: Version;
  versions: readonly Version[];
  defective: boolean;
  /** The form was sent on this screen a moment ago: the lock plays once. A revisit shows the still. */
  justSent: boolean;
  language: Language;
  t: T;
  busy: boolean;
  problemLine: string | null;
  onDownload: (versionId: string) => void;
  onNewVersion: () => void;
}

export function ResultScreen({ taxYear, latest, versions, defective, justSent, language, t, busy, problemLine, onDownload, onNewVersion }: ResultProps) {
  const rtl = useOptionalDirection() === 'rtl';
  const Signature = rtl ? SignatureRtlIcon : SignatureIcon;
  const when = (iso: string | null) => (iso ? { date: longDay(iso, language), time: clock(iso, language) } : { date: '', time: '' });
  const aid = language === 'he' ? null : EMPLOYEE_COPY_AID[language];

  return (
    <section className="f101-result" aria-live="polite">
      <header className="f101-year">
        <h2>{t('hosted.form101.title', { year: taxYear })}</h2>
        {defective && <Badge variant="error">{t('hosted.form101.defective')}</Badge>}
      </header>

      {latest.status === 'EMPLOYEE_SIGNED' && (
        <div className="f101-sent">
          <Scene name="form-locked" size={120} motion={justSent ? 'form-locked' : 'none'} />
          <p className="f101-status">{t('hosted.form101.sentAt', when(latest.lockedAt))}</p>
          <p className="f101-status-sub">{t('hosted.form101.waiting')}</p>
          <p className="f101-copy-line" lang="he" dir="rtl">{EMPLOYEE_COPY_LINE_HE}</p>
          {aid && <p className="f101-aid-line" dir="auto">{aid}</p>}
          <Button variant="secondary" isLoading={busy} onClick={() => onDownload(latest.id)}>{t('hosted.form101.downloadCopy')}</Button>
        </div>
      )}

      {latest.status === 'ACCEPTED' && (
        <div className="f101-accepted">
          <Scene name="form-signed" size={120} />
          <p className="f101-status">{t('hosted.form101.accepted')}</p>
          <p className="f101-status-sub">{t('hosted.form101.signedAt', when(latest.acceptedAt))}</p>
          <Button variant="secondary" isLoading={busy} onClick={() => onDownload(latest.id)}>{t('hosted.form101.downloadPdf')}</Button>
          <Button variant="primary" onClick={onNewVersion}>{t('hosted.form101.updateMine')}</Button>
        </div>
      )}

      {latest.status === 'REJECTED' && (
        <div className="f101-rejected">
          <Badge variant="error">{t('hosted.form101.rejected')}</Badge>
          {latest.rejectedReason && <p className="f101-reason" dir="auto">{t('hosted.form101.reason', { reason: latest.rejectedReason })}</p>}
          <Button variant="primary" onClick={onNewVersion}>{t('hosted.form101.newVersion')}</Button>
          <Button variant="ghost" isLoading={busy} onClick={() => onDownload(latest.id)}>{t('hosted.form101.downloadRejected')}</Button>
        </div>
      )}

      {problemLine && <p className="hp-field-error" role="alert">{problemLine}</p>}

      {versions.length > 1 && (
        <ul className="f101-versions" aria-label={t('hosted.form101.versions')}>
          {versions.map((v, i) => {
            const currentAccepted = v.status === 'ACCEPTED' && versions.findIndex((x) => x.status === 'ACCEPTED') === i;
            return (
              <li key={v.id}>
                <span className="f101-version-name">
                  {v.status === 'ACCEPTED' && <Signature size={16} />}
                  {t('hosted.form101.version', { n: v.versionNo })}
                  {v.status === 'ACCEPTED' && ` · ${t(currentAccepted ? 'hosted.form101.current' : 'hosted.form101.earlier')}`}
                </span>
                {v.status === 'REJECTED' && <Badge variant="warning">{t('hosted.form101.rejected')}</Badge>}
                {v.status === 'REJECTED' && v.rejectedReason && <span className="f101-reason" dir="auto">{v.rejectedReason}</span>}
                {v.status === 'ACCEPTED' && <button type="button" className="hp-link-button" onClick={() => onDownload(v.id)}>{t('hosted.form101.downloadPdf')}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
