import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { SignatureIcon, SignatureRtlIcon } from '../../../components/icons/generated';
import { useLanguage, useOptionalDirection } from '../../../lib/i18n/core';
import type { Employee, PayrollDoor } from '../../api/client';
import { trackForm101 } from '../../analytics/portalAnalytics';
import { CopyField } from '../../components/CopyField';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useForm101Archive, useForm101Invitation, useInviteForm101, useRevokeForm101 } from '../../data/form101Queries';
import { formatDay } from '../../format/dates';
import { toInt } from '../form-101/form101Rules';
import { defaultTaxYear, form101LinkUrl, form101StateOf } from './form101Rules';

/**
 * MUT-1905 (ux.md E5, E6 S16): the employee drawer's «Form 101» part. The year, one chip only for a problem, the
 * invitation as a pane in this drawer (never a drawer on a drawer), and the versions, newest first. The link is shown
 * once, in the creation answer (the server keeps its digest): shared or copied right then.
 */
export function Form101Part({ door, employee, writable, onReview }: { door: PayrollDoor; employee: Employee; writable: boolean; onReview: (versionId: string) => void }) {
  const { t, language } = useLanguage();
  const [chosen, setYear] = useState<number | null>(null);
  const archive = useForm101Archive(door, employee.id);
  // The newest year with a form, else the year to invite for (December: next year's).
  const year = chosen ?? archive.data?.versions.reduce<number | null>((top, v) => (top === null || v.taxYear > top ? v.taxYear : top), null) ?? defaultTaxYear(new Date());
  const invitation = useForm101Invitation(door, employee.id, year, archive.data !== undefined);
  const [pane, setPane] = useState<'main' | 'invite'>('main');
  const [fresh, setFresh] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const revoke = useRevokeForm101(door, employee.id);
  const showToast = useToast();
  const Signature = useOptionalDirection() === 'rtl' ? SignatureRtlIcon : SignatureIcon;

  if (archive.isError || invitation.isError) return <Unreachable onRetry={() => { void archive.refetch(); void invitation.refetch(); }} />;
  if (!archive.data || !invitation.data) return <Skeleton />;

  const versions = archive.data.versions;
  const years = [...new Set([year, ...versions.map((v) => v.taxYear)])].sort((a, b) => b - a);
  const shown = versions.filter((v) => v.taxYear === year);
  const live = invitation.data.invitation;
  const state = form101StateOf(versions, year, live !== null, new Date());
  const chip = state === 'missing' ? ['warning', 'missingForm'] : state === 'defective' ? ['error', 'defective'] : state === 'rejected' ? ['warning', 'rejected'] : null;

  if (pane === 'invite') {
    return <InvitePane door={door} employeeId={employee.id} year={year} replaces={live !== null} onDone={(token) => { setFresh(token); setPane('main'); }} onCancel={() => setPane('main')} />;
  }

  return (
    <div className="hp-emp-f101">
      <header className="hp-emp-f101-year">
        {years.length > 1 ? (
          <SegmentedControl<string> ariaLabel={t('hosted.employees.form101.taxYear')} value={String(year)} onChange={(v) => setYear(toInt(v))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        ) : (
          <h3>{year}</h3>
        )}
        {chip && <Badge variant={chip[0] as 'warning' | 'error'}>{t(`hosted.employees.form101.${chip[1]}`)}</Badge>}
      </header>

      {fresh && <FreshLink url={form101LinkUrl(window.location.origin, fresh)} />}

      {writable && !stopping && (
        <div className="hp-emp-actions">
          {live ? (
            <>
              <span className="hp-emp-link-state">{t('hosted.employees.form101.inviteRow', { date: formatDay(live.createdAt.slice(0, 10), language) })}</span>
              <Button variant="ghost" size="sm" onClick={() => setPane('invite')}>{t('hosted.employees.form101.newLink')}</Button>
              <Button variant="ghost" size="sm" onClick={() => setStopping(true)}>{t('hosted.employees.form101.cancelInvite')}</Button>
            </>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setPane('invite')}>{t('hosted.employees.form101.invite')}</Button>
          )}
        </div>
      )}
      {stopping && (
        <InPlaceConfirm
          appearance="row"
          message={t('hosted.employees.form101.cancelInviteConfirm')}
          cancelLabel={t('hosted.employees.form101.back')}
          confirmLabel={t('hosted.employees.form101.cancelInvite')}
          busy={revoke.isPending}
          onCancel={() => setStopping(false)}
          onConfirm={() => void revoke.mutateAsync(year).then(() => { setStopping(false); setFresh(null); }).catch(() => showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' }))}
        />
      )}

      <ul className="hp-emp-f101-versions" aria-label={t('hosted.employees.form101.versions')}>
        {shown.map((v) => {
          const current = v.status === 'ACCEPTED' && shown.find((x) => x.status === 'ACCEPTED')?.id === v.id;
          return (
            <li key={v.id}>
              <button type="button" className="hp-emp-f101-row" onClick={() => onReview(v.id)}>
                <span className="hp-emp-f101-name">
                  {v.status === 'ACCEPTED' && <Signature size={16} />}
                  {t('hosted.employees.form101.version', { n: v.versionNo })}
                  {v.status === 'ACCEPTED' && ` · ${t(current ? 'hosted.employees.form101.current' : 'hosted.employees.form101.earlier')}`}
                  {v.status === 'EMPLOYEE_SIGNED' && ` · ${t('hosted.employees.form101.waiting')}`}
                </span>
                {v.status === 'REJECTED' && <Badge variant="warning">{t('hosted.employees.form101.rejected')}</Badge>}
              </button>
              {v.status === 'REJECTED' && v.rejectedReason && <small className="hp-emp-by" dir="auto">{v.rejectedReason}</small>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FreshLink({ url }: { url: string }) {
  const { t } = useLanguage();
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <section className="hp-emp-link">
      <CopyField label={t('hosted.employees.form101.linkField')} value={url} />
      {canShare && <Button type="button" variant="secondary" size="sm" onClick={() => void navigator.share({ url }).catch(() => undefined)}>{t('hosted.employees.form101.share')}</Button>}
    </section>
  );
}

function InvitePane({ door, employeeId, year, replaces, onDone, onCancel }: { door: PayrollDoor; employeeId: string; year: number; replaces: boolean; onDone: (token: string) => void; onCancel: () => void }) {
  const { t, language } = useLanguage();
  const invite = useInviteForm101(door, employeeId);
  const [taxYear, setTaxYear] = useState(String(year));
  const [contact, setContact] = useState('');
  const [problem, setProblem] = useState<'contact' | 'failed' | null>(null);

  async function create() {
    setProblem(null);
    const y = toInt(taxYear);
    if (contact.trim().length < 5 || !Number.isInteger(y)) return setProblem('contact');
    try {
      const made = await invite.mutateAsync({ taxYear: y, contact: contact.trim(), locale: language });
      trackForm101('form101_invited', { tax_year: y, contact_kind: made.contactKind === 'EMAIL' ? 'email' : 'mobile' });
      onDone(made.token);
    } catch (failure) {
      const reason = (failure as { details?: { reason?: string } }).details?.reason;
      setProblem(reason === 'F101_CONTACT_INVALID' ? 'contact' : 'failed');
    }
  }

  return (
    <form className="hp-emp-f101-pane" noValidate onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <Input label={t('hosted.employees.form101.taxYear')} inputMode="numeric" dir="ltr" value={taxYear} onChange={(e) => setTaxYear(e.target.value)} />
      <Input label={t('hosted.employees.form101.contact')} dir="auto" autoComplete="off" value={contact} error={problem === 'contact' ? t('hosted.employees.form101.contactInvalid') : undefined} onChange={(e) => setContact(e.target.value)} />
      {replaces && <p className="hp-emp-link-state">{t('hosted.employees.form101.replacesLink')}</p>}
      {problem === 'failed' && <p className="hp-field-error" role="alert">{t('hosted.employees.errors.unreachable')}</p>}
      <div className="hp-emp-actions">
        <Button type="button" variant="ghost" onClick={onCancel}>{t('hosted.employees.form101.back')}</Button>
        <Button type="submit" variant="primary" isLoading={invite.isPending}>{t('hosted.employees.form101.createLink')}</Button>
      </div>
    </form>
  );
}
