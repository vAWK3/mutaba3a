import { useMemo } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { EmployeeSummary, HostedProfile, PayrollDoor } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { omitShellOverlay } from '../../data/filters';
import { useEmployees } from '../../data/payrollQueries';
import { useAccountants } from '../../data/sharingQueries';
import { useMe, useWritableFor } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { profileSheetPath } from '../../shell/youRoutes';
import { PageHeader } from '../views/shared';
import { EmployeeDrawer } from './EmployeeDrawer';
import { Form101Waiting } from './Form101Waiting';
import { useForm101Chips } from './useForm101Chips';
import { Form101ReviewDrawer } from './Form101ReviewDrawer';
import { FORM_101_FEATURE, parseReviewKey, reviewKeyOf } from './form101Rules';
import { EMPLOYEE_DRAWER_KEYS, employeesOpen, fullName, progressOf, sortEmployees, type EmployeesSearch } from './employeeRules';

/**
 * MUT-995 (epic MUT-989, Basel's pick A): one business profile's Employees, `/p/$profileId/you/employees`: a list, and
 * the employee in a drawer (`?employee=<id>`, `?employee=new`). A child of the profile like Sharing, so the You island
 * stays lit and no destination is added. Only the profile's owner gets it, signed in, where PAYROLL is on; anyone else
 * goes back to You › Profiles.
 */
/** MUT-1657: `embedded` is the Employees section of the profile's settings page (it names the profile and leads back itself). */
export function EmployeesPage({ profile, search, embedded = false }: { profile: HostedProfile; search: EmployeesSearch; embedded?: boolean }) {
  const me = useMe();
  const local = useIsLocalMode();
  if (!employeesOpen(me, profile, local)) return <Navigate to={`/p/${profile.id}`} replace />;
  return <EmployeesBody profile={profile} search={search} embedded={embedded} />;
}

type Raw = Record<string, unknown>;

function EmployeesBody({ profile, search, embedded }: { profile: HostedProfile; search: EmployeesSearch; embedded: boolean }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const me = useMe();
  const writable = useWritableFor(profile);
  const door = useMemo<PayrollDoor>(() => ({ kind: 'profile', profileId: profile.id }), [profile.id]);
  const employees = useEmployees(door);
  const form101On = Boolean(me.user.features?.includes(FORM_101_FEATURE));
  const chips = useForm101Chips(door, employees.data?.items ?? [], form101On, profile.id);
  const review = parseReviewKey(search.form101);
  // "Added by …": the accountants' names where the owner can read them; one active accountant is named, several are not guessed.
  const accountants = useAccountants(profile.id);

  const setEmployee = (employee: string | undefined, replace = false) =>
    void navigate({
      to: '.',
      search: (prev: Raw) => {
        const rest: Raw = { ...prev };
        for (const key of EMPLOYEE_DRAWER_KEYS) delete rest[key];
        return { ...rest, ...omitShellOverlay(employee ? { employee } : {}) };
      },
      replace: replace || employee === undefined,
    } as never);

  const setReview = (employeeId: string, versionId: string) =>
    void navigate({ to: '.', search: (prev: Raw) => ({ ...prev, ...omitShellOverlay({ form101: reviewKeyOf(employeeId, versionId) }) }) } as never);

  const authorOf = (userId: string | null): string | null => {
    if (!userId || userId === me.user.id) return null;
    const owner = profile.owners?.find((o) => o.userId === userId);
    if (owner) return t('hosted.employees.by', { name: owner.name ?? owner.email });
    const active = (accountants.data?.items ?? []).filter((grant) => grant.status === 'active');
    return active.length === 1 ? t('hosted.employees.by', { name: active[0].name ?? active[0].email }) : t('hosted.employees.byAccountant');
  };

  const addButton = writable ? (
    <Button variant="primary" size="sm" onClick={() => setEmployee('new')}>
      {t('hosted.employees.add')}
    </Button>
  ) : null;

  const columns = useMemo<Column<EmployeeSummary>[]>(
    () => [
      {
        key: 'name', phone: 'title',
        header: t('hosted.employees.columns.name'),
        cell: (row) => <span dir="auto">{fullName(row)}</span>,
      },
      { key: 'position', header: t('hosted.employees.columns.position'), cell: (row) => <span dir="auto">{row.position ?? '—'}</span> },
      {
        key: 'documents', phone: (row) => (progressOf(row).done < progressOf(row).total ? 'detail' : 'hide'),
        header: t('hosted.employees.columns.documents'),
        cell: (row) => {
          const { done, total } = progressOf(row);
          return total === 0 ? '—' : t('hosted.employees.progress', { n: String(done), total: String(total) });
        },
      },
      { key: 'status', phone: 'detail', header: t('hosted.employees.columns.status'), cell: (row) => (row.status === 'LEFT' ? <span className="hp-emp-chip hp-emp-chip--na">{t('hosted.employees.status.left')}</span> : chips.chipOf(row.id)) },
    ],
    [t, chips],
  );

  return (
    <>
      {embedded ? (
        addButton && <div className="hp-page-actions hp-page-actions--start">{addButton}</div>
      ) : (
        <PageHeader title={t('hosted.employees.title')} back={{ ...profileSheetPath(profile.id), label: t('hosted.employees.back') }}>
          {addButton}
        </PageHeader>
      )}
      {form101On && <Form101Waiting door={door} onReview={(employeeId, versionId) => setReview(employeeId, versionId)} />}
      <QueryView queries={[employees]} data={employees.data} isEmpty={(data) => data.items.length === 0} empty={<Empty title={t('hosted.employees.empty')} action={addButton} />}>
        {(data) => <HostedTable label={t('hosted.employees.title')} columns={columns} rows={sortEmployees(data.items, language)} rowKey={(row) => row.id} onRowClick={(row) => setEmployee(row.id)} />}
      </QueryView>
      {search.employee && (
        <EmployeeDrawer
          key={search.employee}
          door={door}
          employeeId={search.employee}
          actor="owner"
          writable={writable}
          canFile={writable}
          authorOf={authorOf}
          onReview={setReview}
          onClose={() => setEmployee(undefined)}
          onOpen={(id) => setEmployee(id, true)}
        />
      )}
      {review && <Form101ReviewDrawer door={door} employeeId={review.employeeId} versionId={review.versionId} writable={writable} onClose={() => setEmployee(undefined)} />}
    </>
  );
}
