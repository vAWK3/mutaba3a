import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type CreateEmployeeRequest, type EmployeeSummary, type Payslip, type Employee, type PayrollChecklistItem, type PayrollDoor, type UpdateEmployeeRequest } from '../api/client';
import type { HoursAnswer } from '../pages/employees/hoursRules';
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

export function useEmployees(door: PayrollDoor, enabled = true) {
  return useQuery({ enabled, queryKey: employeesKey(door), queryFn: ({ signal }) => api.payrollEmployees(door, signal) });
}

const hoursKey = (profileId: string) => profileKey(profileId, 'payroll', 'client', 'hours');

/**
 * MUT-2576 (ADR-780): the month of hours filed to this accountant. Employees' health data: held only while a page shows
 * it (`gcTime` 0), asked again on every look (`staleTime` 0). A 404 (access ended, or off) is an answer, not an error:
 * it replaces what was held, so no figure outlives it.
 */
export function usePayrollHours(profileId: string, month: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...hoursKey(profileId), month],
    queryFn: async ({ signal }): Promise<HoursAnswer | { access: 'gone' }> => {
      try {
        return await api.payrollHours(profileId, month, signal);
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return { access: 'gone' };
        throw failure;
      }
    },
    gcTime: 0,
    staleTime: 0,
  });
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

/** The desk's month status (outside any profile: the accountant's clients). */
export const MONTH_STATUS_KEY = ['payroll', 'month-status'] as const;

export function useMonthStatus(month: string | undefined, enabled: boolean) {
  return useQuery({ enabled, queryKey: [...MONTH_STATUS_KEY, month ?? 'default'], queryFn: ({ signal }) => api.payrollMonthStatus(month, signal), staleTime: 30_000 });
}

/** Each employee's payslips (shared with the drawer's Payslips part), for the month column of one client's Payroll. */
export function useEmployeesPayslips(door: PayrollDoor, employees: readonly EmployeeSummary[]) {
  return useQueries({
    queries: employees.map((employee) => ({ queryKey: payslipsKey(door, employee.id), queryFn: ({ signal }: { signal: AbortSignal }) => api.payrollPayslips(door, employee.id, signal) })),
  });
}

export function useRefetchPayroll(door: PayrollDoor) {
  const queryClient = useQueryClient();
  return (employeeId?: string) => {
    void queryClient.invalidateQueries({ queryKey: employeesKey(door) });
    if (employeeId) {
      void queryClient.invalidateQueries({ queryKey: employeeKey(door, employeeId) });
      void queryClient.invalidateQueries({ queryKey: payslipsKey(door, employeeId) });
    }
    void queryClient.invalidateQueries({ queryKey: MONTH_STATUS_KEY });
    // MUT-2576: a payslip filed or withdrawn changes whether it is older than the hours.
    if (door.kind === 'client') void queryClient.invalidateQueries({ queryKey: hoursKey(door.profileId) });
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

/** A payslip PDF for an employee and month: start, PUT the bytes, complete (the desk's count goes up on the refetch). */
export async function uploadPayslipFile(door: PayrollDoor, employeeId: string, month: string, file: File, batch: 'SINGLE' | 'BULK' = 'SINGLE'): Promise<Payslip> {
  const { fileId, upload } = await api.startPayslipUpload(door, employeeId, { month, filename: file.name, sizeBytes: file.size });
  await putToSignedUrl(upload.url, upload.headers, file);
  return api.completePayslipUpload(door, employeeId, fileId, { month, batch });
}

export function useUploadPayslip(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: ({ month, file }: { month: string; file: File }) => uploadPayslipFile(door, employeeId, month, file), onSuccess: () => refetch(employeeId) });
}

/**
 * MUT-1575 (ADR-628): a payslip's proposed pay. The read waits for the scan (422 ATTACHMENT_NOT_READY, tried again every
 * two seconds for half a minute); any other failure leaves no proposal and the person types the amount. Never kept
 * (gcTime 0): the amount is a proposal, and it is never logged.
 */
export function usePayslipReading(door: PayrollDoor, employeeId: string, payslipId: string) {
  return useQuery({
    queryKey: profileKey(door.profileId, 'payroll', doorKey(door), 'payslip-reading', payslipId),
    queryFn: () => api.readPayslip(door, employeeId, payslipId),
    retry: (count, failure) => count < 15 && failure instanceof ApiError && failure.status === 422,
    retryDelay: 2000,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useLinkPayslipExpense(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ payslipId, expenseId }: { payslipId: string; expenseId: string }) => api.linkPayslipExpense(door, employeeId, payslipId, expenseId),
    onSuccess: () => {
      refetch(employeeId);
      // The expense it made or proved changes the books' lists.
      void queryClient.invalidateQueries({ queryKey: profileKey(door.profileId) });
    },
  });
}

export function useWithdrawPayslip(door: PayrollDoor, employeeId: string) {
  const refetch = useRefetchPayroll(door);
  return useMutation({ mutationFn: (payslipId: string) => api.withdrawPayslip(door, employeeId, payslipId), onSuccess: () => refetch(employeeId) });
}

/** A signed 60-second link, opened or saved at once: it is never kept, shown or logged. */
export async function openPayrollDownload(get: () => Promise<{ url: string }>): Promise<void> {
  const { url } = await get();
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) window.location.assign(url);
}

export type { Employee };
