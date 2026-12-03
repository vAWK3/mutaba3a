import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { employeesOpen } from '../pages/employees/employeeRules';
import { useMe } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { RowGroup, RowNavLink } from './YouRows';

/**
 * MUT-995: the way into the open profile's Employees, in You › Profiles. Shown only to the profile's owner, on a
 * business profile, where the server's PAYROLL flag names itself on /v1/me (`employeesOpen`), never signed out.
 */
export function EmployeesEntryRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const me = useMe();
  const local = useIsLocalMode();
  if (!employeesOpen(me, profile, local)) return null;
  return (
    <RowGroup>
      <RowNavLink to={`/p/${profile.id}/you/employees`} label={t('hosted.employees.title')} />
    </RowGroup>
  );
}
