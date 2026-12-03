import { useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type Employee, type PayrollChecklistItem, type PayrollDoor } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { CopyField } from '../../components/CopyField';
import { useToast } from '../../components/Toast';
import { openPayrollDownload, useCreateUploadLink, useRevokeUploadLink, useSetItemStatus, useUploadItemFile } from '../../data/payrollQueries';
import { formatDay } from '../../format/dates';
import { fileProblem, itemActions, linkStateOf, uploadErrorKey, uploadLinkUrl } from './employeeRules';

/**
 * MUT-995: the Documents part. The upload link first (the primary action on a new employee), then the checklist by
 * group: each item with its state, the file's owner ("Added by …"), and what can be done to it. The leaving group is
 * there once the employee has an end date (the server adds the items then).
 */

const STATUS_KEY: Record<PayrollChecklistItem['status'], string> = { PENDING: 'pending', UPLOADED: 'uploaded', CONFIRMED: 'confirmed', NOT_APPLICABLE: 'na' };

export function EmployeeDocuments({
  door,
  employee,
  actor,
  writable,
  authorOf,
}: {
  door: PayrollDoor;
  employee: Employee;
  actor: 'owner' | 'accountant';
  writable: boolean;
  authorOf?: (userId: string | null) => string | null;
}) {
  const { t } = useLanguage();
  const groups = (['START', 'LEAVING'] as const).map((group) => ({ group, items: employee.items.filter((item) => item.group === group) })).filter((entry) => entry.items.length > 0);
  return (
    <div className="hp-emp-docs">
      {writable && <UploadLink door={door} employee={employee} />}
      {groups.map(({ group, items }) => (
        <section key={group} className="hp-emp-group" aria-labelledby={`emp-group-${group}`}>
          <h3 id={`emp-group-${group}`}>{t(group === 'START' ? 'hosted.employees.group.start' : 'hosted.employees.group.leaving')}</h3>
          <ul className="hp-emp-items">
            {items.map((item) => (
              <ItemRow key={item.key} door={door} employee={employee} item={item} actor={actor} writable={writable} authorOf={authorOf} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function UploadLink({ door, employee }: { door: PayrollDoor; employee: Employee }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const create = useCreateUploadLink(door, employee.id);
  const revoke = useRevokeUploadLink(door, employee.id);
  // The token is in the creation answer only (the store keeps its digest): held here while this drawer is open.
  const [fresh, setFresh] = useState<{ url: string } | null>(null);
  const state = linkStateOf(employee.uploadLink);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function make() {
    try {
      const link = await create.mutateAsync();
      setFresh({ url: uploadLinkUrl(window.location.origin, link.token) });
      void trackPortal('payroll_link_created', {});
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  async function stop() {
    try {
      await revoke.mutateAsync();
      setFresh(null);
      void trackPortal('payroll_link_revoked', {});
      showToast(t('hosted.employees.link.revoked'), { tone: 'info' });
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  const live = state.state === 'live';
  return (
    <section className="hp-emp-link">
      {fresh && live && (
        <>
          <CopyField label={t('hosted.employees.link.field')} value={fresh.url} />
          {canShare && (
            <Button type="button" variant="secondary" size="sm" onClick={() => void navigator.share({ url: fresh.url }).catch(() => undefined)}>
              {t('hosted.employees.link.share')}
            </Button>
          )}
        </>
      )}
      {live && <p className="hp-emp-link-state">{t('hosted.employees.link.live', { date: formatDay(state.expiresAt.slice(0, 10), language) })}</p>}
      {state.state === 'expired' && <p className="hp-emp-link-state">{t('hosted.employees.link.expired')}</p>}
      <div className="hp-emp-actions">
        <Button type="button" variant={live ? 'secondary' : 'primary'} size="sm" isLoading={create.isPending} onClick={() => void make()}>
          {t(live || state.state === 'expired' ? 'hosted.employees.link.new' : 'hosted.employees.link.send')}
        </Button>
        {live && (
          <Button type="button" variant="ghost" size="sm" isLoading={revoke.isPending} onClick={() => void stop()}>
            {t('hosted.employees.link.revoke')}
          </Button>
        )}
      </div>
    </section>
  );
}

function ItemRow({
  door,
  employee,
  item,
  actor,
  writable,
  authorOf,
}: {
  door: PayrollDoor;
  employee: Employee;
  item: PayrollChecklistItem;
  actor: 'owner' | 'accountant';
  writable: boolean;
  authorOf?: (userId: string | null) => string | null;
}) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadItemFile(door, employee.id);
  const setStatus = useSetItemStatus(door, employee.id);
  const [problem, setProblem] = useState<'type' | 'size' | 'unreachable' | null>(null);
  const actions = itemActions(item);
  const scan = item.file?.scanStatus;
  const state = scan === 'INFECTED' || scan === 'FAILED' ? 'refused' : item.file && scan === 'PENDING' ? 'checking' : STATUS_KEY[item.status];
  const by = item.file ? authorOf?.(item.statusByUserId) ?? null : null;

  async function pick(file: File | undefined) {
    if (!file) return;
    const early = fileProblem(file);
    if (early) {
      setProblem(early);
      return;
    }
    setProblem(null);
    try {
      await upload.mutateAsync({ itemKey: item.key, file });
      void trackPortal('payroll_document_uploaded', { by: actor });
    } catch (failure) {
      setProblem(uploadErrorKey(failure));
    }
  }

  async function change(status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING') {
    try {
      await setStatus.mutateAsync({ itemKey: item.key, status });
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  async function view() {
    try {
      await openPayrollDownload(() => api.payrollItemDownload(door, employee.id, item.key, 'inline'));
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  return (
    <li className="hp-emp-item" data-status={item.status} data-testid={`item-${item.key}`}>
      <div className="hp-emp-item-head">
        <span className="hp-emp-item-name" dir="auto">
          {item.names[language]}
        </span>
        <span className={`hp-emp-chip hp-emp-chip--${state}`}>{t(`hosted.employees.item.${state}`)}</span>
      </div>
      {by && <small className="hp-emp-by">{by}</small>}
      {item.file && item.file.scanStatus === 'CLEAN' && item.file.uploadedAt && <small className="hp-emp-by">{formatDay(item.file.uploadedAt.slice(0, 10), language)}</small>}
      {problem && (
        <p className="hp-field-error" role="alert">
          {t(`hosted.employees.errors.${problem === 'type' ? 'fileType' : problem === 'size' ? 'fileSize' : 'unreachable'}`)}
        </p>
      )}
      <div className="hp-emp-actions">
          {writable && actions.upload && (
            <>
              <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.heic,application/pdf,image/jpeg,image/png,image/heic" aria-label={`${t('hosted.employees.action.upload')} ${item.names[language]}`} onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = '';
              }} />
              <Button type="button" variant="secondary" size="sm" isLoading={upload.isPending} onClick={() => input.current?.click()}>
                {t(item.file ? 'hosted.employees.action.replace' : 'hosted.employees.action.upload')}
              </Button>
            </>
          )}
          {actions.view && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void view()}>
              {t('hosted.employees.action.view')}
            </Button>
          )}
          {writable && actions.confirm && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void change('CONFIRMED')}>
              {t('hosted.employees.action.confirm')}
            </Button>
          )}
          {writable && actions.notNeeded && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void change('NOT_APPLICABLE')}>
              {t('hosted.employees.action.notNeeded')}
            </Button>
          )}
          {writable && actions.reopen && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void change('PENDING')}>
              {t('hosted.employees.action.reopen')}
            </Button>
          )}
      </div>
    </li>
  );
}

