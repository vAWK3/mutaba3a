import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type EmployeeSummary, type PayrollDoor, type Schemas } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-1905 (story MUT-1887, ADR-546): the employer's Form 101 hooks, one set for both doors. Keys start with
 * `['p', profileId]` like every portal query. The server's answer is the truth: a write refetches the queue, the
 * archive and the invitation. The token only ever comes back from `useInviteForm101` and is never cached.
 */
export type Form101Summary = Schemas['Form101VersionSummary'];
const root = (door: PayrollDoor) => profileKey(door.profileId, 'payroll', door.kind, 'form101');
export const form101QueueKey = (door: PayrollDoor) => [...root(door), 'queue'];
export const form101ArchiveKey = (door: PayrollDoor, employeeId: string, taxYear?: number) => [...root(door), 'archive', employeeId, taxYear ?? 'all'];
export const form101InvitationKey = (door: PayrollDoor, employeeId: string, taxYear: number) => [...root(door), 'invitation', employeeId, taxYear];

export function useForm101Queue(door: PayrollDoor, enabled: boolean) {
  return useQuery({ enabled, queryKey: form101QueueKey(door), queryFn: ({ signal }) => api.form101Queue(door, signal) });
}

export function useForm101Archive(door: PayrollDoor, employeeId: string, taxYear?: number, enabled = true) {
  return useQuery({ enabled, queryKey: form101ArchiveKey(door, employeeId, taxYear), queryFn: ({ signal }) => api.form101Archive(door, employeeId, taxYear, signal) });
}

export function useForm101Invitation(door: PayrollDoor, employeeId: string, taxYear: number, enabled = true) {
  return useQuery({ enabled, queryKey: form101InvitationKey(door, employeeId, taxYear), queryFn: ({ signal }) => api.form101Invitation(door, employeeId, taxYear, signal) });
}

/** One archive read per row for the list's problem chips (current tax year); off where Form 101 is off. */
export function useForm101Rows(door: PayrollDoor, rows: readonly EmployeeSummary[], taxYear: number, enabled: boolean) {
  return useQueries({ queries: rows.map((row) => ({ enabled, queryKey: form101ArchiveKey(door, row.id, taxYear), queryFn: ({ signal }: { signal: AbortSignal }) => api.form101Archive(door, row.id, taxYear, signal) })) });
}

function useRefresh(door: PayrollDoor) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: root(door) });
}

export function useInviteForm101(door: PayrollDoor, employeeId: string) {
  const refresh = useRefresh(door);
  return useMutation({ mutationFn: (body: Schemas['CreateForm101InvitationRequest']) => api.createForm101Invitation(door, employeeId, body), onSuccess: refresh });
}

export function useRevokeForm101(door: PayrollDoor, employeeId: string) {
  const refresh = useRefresh(door);
  return useMutation({ mutationFn: (taxYear: number) => api.revokeForm101Invitation(door, employeeId, taxYear), onSuccess: refresh });
}

export function useForm101Review(door: PayrollDoor, employeeId: string, versionId: string, reveal: boolean) {
  return useQuery({ queryKey: [...root(door), 'review', employeeId, versionId, reveal], queryFn: ({ signal }) => api.form101Review(door, employeeId, versionId, reveal, signal), gcTime: 0 });
}

export function useDecideForm101(door: PayrollDoor, employeeId: string, versionId: string) {
  const refresh = useRefresh(door);
  return {
    signed: useMutation({ mutationFn: (file: Blob) => api.form101UploadSigned(door, employeeId, versionId, file), onSuccess: refresh }),
    accept: useMutation({ mutationFn: () => api.form101Accept(door, employeeId, versionId), onSuccess: refresh }),
    reject: useMutation({ mutationFn: (reason: string) => api.form101Reject(door, employeeId, versionId, reason), onSuccess: refresh }),
  };
}
