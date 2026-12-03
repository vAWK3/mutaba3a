import type { HostedProfile } from '../../api/client';

/** Upload, choices and Confirm need the write gate open and read-write expenses on the profile (an accountant reads only). */
export function canWriteStatements(profile: Pick<HostedProfile, 'access'>, gateOpen: boolean): boolean {
  return gateOpen && profile.access.expenses === 'read-write';
}
