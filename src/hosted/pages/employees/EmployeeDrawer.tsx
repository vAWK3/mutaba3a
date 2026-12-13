import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import type { Employee, PayrollDoor } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { Drawer, ReadOnlyFields } from '../../components/Drawer';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useCreateEmployee, useEmployee, useUpdateEmployee } from '../../data/payrollQueries';
import { useMe } from '../../session/me';
import { EmployeeDocuments } from './EmployeeDocuments';
import { Form101Part } from './Form101Part';
import { FORM_101_FEATURE } from './form101Rules';
import { EmployeePayslips } from './EmployeePayslips';
import { EMPTY_DRAFT, createBodyOf, draftOf, draftProblems, employeeErrorOf, fullName, updateBodyOf, type EmployeeDraft, type EmployeeFormError } from './employeeRules';

/**
 * MUT-995 (epic MUT-989, Basel's pick A, 2026-12-03): one employee in a drawer over the list, in three parts:
 * Documents, Payslips, Details. `new` opens the add form; saving it lands on the new employee's Documents, where
 * "Send upload link" is the first action. The same drawer serves the accountant's door (MUT-996), which only adds the
 * payslip filing (`canFile`). Nothing here reaches a log, a toast or an analytics event with a name or an ID number.
 */

export type EmployeePart = 'documents' | 'payslips' | 'details' | 'form101';

export interface EmployeeDrawerProps {
  door: PayrollDoor;
  /** An employee's id, or `new`. */
  employeeId: string;
  actor: 'owner' | 'accountant';
  /** The profile's lapse gate (the owner's door): a read-only profile still opens, without writes. */
  writable?: boolean;
  /** The accountant files payslips; the owner never does (ADR-395). */
  canFile?: boolean;
  /** Who else wrote on this profile, for "Added by …". */
  authorOf?: (userId: string | null) => string | null;
  /** MUT-1905: a version of the employee's Form 101 opened for review (the page holds the review drawer). */
  onReview?: (employeeId: string, versionId: string) => void;
  onClose: () => void;
  onOpen: (employeeId: string) => void;
}

export function EmployeeDrawer(props: EmployeeDrawerProps) {
  const { t } = useLanguage();
  if (props.employeeId === 'new') return <NewEmployee {...props} />;
  return <ExistingEmployee {...props} title={t('hosted.employees.title')} />;
}

function Banner({ error }: { error: EmployeeFormError | null }) {
  const { t } = useLanguage();
  if (!error || error.slot !== 'banner') return null;
  return (
    <p className="hp-field-error" role="alert">
      {t(`hosted.employees.errors.${error.key}`)}
    </p>
  );
}

function NewEmployee({ door, writable = true, onClose, onOpen }: EmployeeDrawerProps) {
  const { t } = useLanguage();
  const create = useCreateEmployee(door);
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<EmployeeFormError | null>(null);

  async function submit(draft: EmployeeDraft) {
    setPending(true);
    setError(null);
    try {
      const employee = await create.mutateAsync(createBodyOf(draft));
      void trackPortal('payroll_employee_added', {});
      if (employee.endOn) void trackPortal('payroll_employee_ended', {});
      onOpen(employee.id);
    } catch (failure) {
      setError(employeeErrorOf(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Drawer
      title={t('hosted.employees.newTitle')}
      onClose={onClose}
      closeLabel={t('hosted.employees.close')}
      readOnly={!writable}
      footer={
        <Button type="submit" form={formId} isLoading={pending}>
          {t('hosted.employees.save')}
        </Button>
      }
    >
      <Banner error={error} />
      <EmployeeForm formId={formId} initial={EMPTY_DRAFT} writable={writable} serverError={error} onSubmit={submit} withEnd={false} />
    </Drawer>
  );
}

function ExistingEmployee({ door, employeeId, actor, writable = true, canFile = false, authorOf, onReview, onClose }: EmployeeDrawerProps & { title: string }) {
  const { t } = useLanguage();
  const query = useEmployee(door, employeeId);
  const [part, setPart] = useState<EmployeePart>('documents');
  const form101On = Boolean(useMe().user.features?.includes(FORM_101_FEATURE));
  const employee = query.data;
  const title = employee ? fullName(employee) : t('hosted.employees.title');

  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('hosted.employees.close')} readOnly={!writable && part === 'details'}>
      {query.isError ? (
        <Unreachable onRetry={() => void query.refetch()} />
      ) : !employee ? (
        <Skeleton />
      ) : (
        <>
          <div className="hp-emp-parts">
            <SegmentedControl<EmployeePart>
              ariaLabel={t('hosted.employees.parts.label')}
              value={part}
              onChange={setPart}
              options={[
                { value: 'documents', label: t('hosted.employees.parts.documents') },
                { value: 'payslips', label: t('hosted.employees.parts.payslips') },
                ...(form101On ? [{ value: 'form101' as const, label: t('hosted.employees.form101.partTab') }] : []),
                { value: 'details', label: t('hosted.employees.parts.details') },
              ]}
            />
          </div>
          {part === 'documents' && <EmployeeDocuments door={door} employee={employee} actor={actor} writable={writable} authorOf={authorOf} />}
          {part === 'payslips' && <EmployeePayslips door={door} employee={employee} canFile={canFile} />}
          {part === 'form101' && <Form101Part door={door} employee={employee} writable={writable} onReview={(versionId) => onReview?.(employee.id, versionId)} />}
          {part === 'details' && <EmployeeDetails door={door} employee={employee} writable={writable} />}
        </>
      )}
    </Drawer>
  );
}

function EmployeeDetails({ door, employee, writable }: { door: PayrollDoor; employee: Employee; writable: boolean }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const update = useUpdateEmployee(door, employee.id);
  const formId = useId();
  const [error, setError] = useState<EmployeeFormError | null>(null);
  const initial = draftOf(employee);

  async function submit(draft: EmployeeDraft) {
    const body = updateBodyOf(initial, draft);
    if (Object.keys(body).length === 0) return;
    setError(null);
    try {
      await update.mutateAsync(body);
      if (body.endOn) void trackPortal('payroll_employee_ended', {});
      showToast(t('hosted.employees.saved'), { tone: 'info' });
    } catch (failure) {
      setError(employeeErrorOf(failure));
    }
  }

  return (
    <>
      <Banner error={error} />
      <EmployeeForm key={employee.updatedAt} formId={formId} initial={initial} writable={writable} serverError={error} onSubmit={submit} withEnd />
      {writable && (
        <div className="hp-emp-actions">
          <Button type="submit" form={formId} isLoading={update.isPending}>
            {t('hosted.employees.save')}
          </Button>
        </div>
      )}
    </>
  );
}

function EmployeeForm({
  formId,
  initial,
  writable,
  serverError,
  onSubmit,
  withEnd,
}: {
  formId: string;
  initial: EmployeeDraft;
  writable: boolean;
  serverError: EmployeeFormError | null;
  onSubmit: (draft: EmployeeDraft) => void;
  withEnd: boolean;
}) {
  const { t } = useLanguage();
  const ids = useId();
  const [draft, setDraft] = useState(initial);
  const [shown, setShown] = useState(false);
  const problems = draftProblems(draft);
  const set = (key: keyof EmployeeDraft) => (value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const idError = serverError?.slot === 'idNumber' ? t(`hosted.employees.errors.${serverError.key === 'taken' ? 'idTaken' : 'idInvalid'}`) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setShown(true);
    if (problems.length === 0) onSubmit(draft);
  }

  const bad = (field: (typeof problems)[number]) => shown && problems.includes(field);
  const message = (field: 'firstName' | 'lastName' | 'startOn' | 'endOn') => {
    if (field === 'endOn') return draft.endOn && draft.startOn && draft.endOn < draft.startOn ? t('hosted.employees.errors.endBeforeStart') : t('hosted.employees.errors.date');
    return field === 'startOn' && draft.startOn ? t('hosted.employees.errors.date') : t('hosted.employees.errors.required');
  };

  return (
    <form id={formId} noValidate onSubmit={submit}>
      <ReadOnlyFields readOnly={!writable}>
        <div className="hp-field">
          <label htmlFor={`${ids}-first`}>{t('hosted.employees.field.firstName')}</label>
          <input id={`${ids}-first`} className={`input ${bad('firstName') ? 'input-error' : ''}`} name="firstName" dir="auto" autoComplete="off" maxLength={80} value={draft.firstName} aria-invalid={bad('firstName')} onChange={(e) => set('firstName')(e.target.value)} />
          {bad('firstName') && <p className="hp-field-error">{message('firstName')}</p>}
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-last`}>{t('hosted.employees.field.lastName')}</label>
          <input id={`${ids}-last`} className={`input ${bad('lastName') ? 'input-error' : ''}`} name="lastName" dir="auto" autoComplete="off" maxLength={80} value={draft.lastName} aria-invalid={bad('lastName')} onChange={(e) => set('lastName')(e.target.value)} />
          {bad('lastName') && <p className="hp-field-error">{message('lastName')}</p>}
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-id`}>{t('hosted.employees.field.idNumber')}</label>
          <input id={`${ids}-id`} className={`input ${idError ? 'input-error' : ''}`} name="idNumber" dir="ltr" inputMode="text" autoComplete="off" maxLength={40} value={draft.idNumber} aria-invalid={idError !== null} onChange={(e) => set('idNumber')(e.target.value)} />
          {idError && <p className="hp-field-error">{idError}</p>}
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-position`}>{t('hosted.employees.field.position')}</label>
          <input id={`${ids}-position`} className="input" name="position" dir="auto" autoComplete="off" maxLength={120} value={draft.position} onChange={(e) => set('position')(e.target.value)} />
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-start`}>{t('hosted.employees.field.startOn')}</label>
          <DateInput id={`${ids}-start`} className={`input ${bad('startOn') ? 'input-error' : ''}`} name="startOn" value={draft.startOn} aria-invalid={bad('startOn')} onChange={(e) => set('startOn')(e.target.value)} />
          {bad('startOn') && <p className="hp-field-error">{message('startOn')}</p>}
        </div>
        {withEnd && (
          <div className="hp-field">
            <label htmlFor={`${ids}-end`}>{t('hosted.employees.field.endOn')}</label>
            <DateInput id={`${ids}-end`} className={`input ${bad('endOn') ? 'input-error' : ''}`} name="endOn" value={draft.endOn} aria-invalid={bad('endOn')} onChange={(e) => set('endOn')(e.target.value)} />
            {bad('endOn') && <p className="hp-field-error">{message('endOn')}</p>}
          </div>
        )}
      </ReadOnlyFields>
    </form>
  );
}
