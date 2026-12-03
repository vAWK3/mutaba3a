import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CreateEmployeeRequest, type Employee, type PayrollChecklistItem, type PayrollDoor, type UpdateEmployeeRequest } from '../api/client';
import { profileKey } from '../session/me';
import { putToSignedUrl } from './receiptUpload';

/**
 * MUT-995 (epic MUT-989): the payroll hooks, one set for both doors (the owner's profile route and the accountant's
 * client route). Keys start with `['p', profileId]` like every portal query, so nothing crosses profiles and sign-out
 * drops it all. The server's answer is the source of truth: every write refetches the list and the employee.
 * Nothing here is ever logged or sent to analytics with a name, an ID number or a file name (ADR-396).
 */

const doorKey = (door: PayrollDoor) => door.kind;
export const employeesKey = (door: PayrollDoor) => profileKey(door.profileId, 'payroll', doorKey(door), 'employees');
export const employeeKey = (door: PayrollDoor, employeeId: string) => profileKey(door.profileId, 'payroll', doorKey(door), 'employee', employeeId);
export const payslipsKey = (door: PayrollDoor, employeeId: string) => profileKey(door.profileId, 'payroll', doorKey(door), 'payslips', employeeId);

export function useEmployees(door: PayrollDoor) {
  return useQuery({ queryKey: employeesKey(door), queryFn: ({ signal }) => api.payrollEmployees(door, signal) });
}

export function useEmployee(door: PayrollDoor, employeeId: string | null) {
  return useQuery({
    enabled: employeeId !== null,
    queryKey: employeeKey(door, employeeId ?? ''),
    queryFn: ({ signal }) => api.payrollEmployee(door, employeeId as string, signal),
    // The full ID number is on this read (audited once a day): never keep it around after the drawer closes.
    gcTime: 0,
  });
}

export function usePayslips(door: PayrollDoor, employeeId: string, enabled = true) {
  return useQuery({ enabled, queryKey: payslipsKey(door, employeeId), queryFn: ({ signal }) => api.payrollPayslips(door, employeeId, signal) });
}

export function useRefetchPayroll(door: PayrollDoor) {
  const queryClient = useQueryClient();
  return (employeeId?: string) => {
    void queryClient.invalidateQueries({ queryKey: employeesKey(door) });
    if (employeeId) {
      void queryClient.invalidateQueries({ queryKey: employeeKey(door, employeeId) });
      void queryClient.invalidateQueries({ queryKey: payslipsKey(door, employeeId) });
    }
    void queryClient.invalidateQueries({ queryKey: profileKey(door.profileId, 'payroll', 'month-status') });
  };
}

export function useCreateEmployee(door: PayrollDoor) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: (body: CreateEmployeeRequest) => api.createPayrollEmployee(door, body), onSuccess: (employee) => refetch(employee.id) });
}

export function useUpdateEmployee(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: (body: UpdateEmployeeRequest) => api.updatePayrollEmployee(door, employeeId, body), onSuccess: () => refetch(employeeId) });
}

export function useSetItemStatus(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({
    mutationFn: ({ itemKey, status }: { itemKey: string; status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING' }) => api.setPayrollItemStatus(door, employeeId, itemKey, status),
    onSuccess: () => refetch(employeeId),
  });
}

/** Start, PUT the bytes to the signed URL, complete. The server keeps the earlier file in the audit trail. */
export async function uploadPayrollItemFile(door: PayrollDoor, employeeId: string, itemKey: string, file: File): Promise<PayrollChecklistItem> {
  const { fileId, upload } = await api.startPayrollItemUpload(door, employeeId, itemKey, {
    filename: file.name,
    mimeType: file.type as 'application/pdf',
    sizeBytes: file.size,
  });
  await putToSignedUrl(upload.url, upload.headers, file);
  return api.completePayrollItemUpload(door, employeeId, itemKey, fileId);
}

export function useUploadItemFile(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: ({ itemKey, file }: { itemKey: string; file: File }) => uploadPayrollItemFile(door, employeeId, itemKey, file), onSuccess: () => refetch(employeeId) });
}

export function useCreateUploadLink(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: () => api.createPayrollUploadLink(door, employeeId), onSuccess: () => refetch(employeeId) });
}

export function useRevokeUploadLink(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: () => api.revokePayrollUploadLink(door, employeeId), onSuccess: () => refetch(employeeId) });
}

/** A signed 60-second link, opened or saved at once: it is never kept, shown or logged. */
export async function openPayrollDownload(get: () => Promise<{ url: string }>): Promise<void> {
  const { url } = await get();
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) window.location.assign(url);
}

export type { Employee };
