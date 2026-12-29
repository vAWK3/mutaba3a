import { useAttemptKey } from './attemptKey';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BillPayment, type BounceChequeRequest, type Cheque, type ChequeAction, type ChequeInput, type ChequeBundleRequest, type ChequeDirection, type ChequeIntake, type ChequeRow, type ConfirmChequeIntakeRequest } from '../api/client';
import { useMeOrNull, useOptionalProfile, profileKey } from '../session/me';
import { invalidateIncome } from './incomeQueries';
import { everyPage } from './queries';
import { offers } from './jurisdiction';

/**
 * MUT-1415 (epic MUT-1401, ADR-493): the portal's cheque hooks, shared with the cheques a business pays with (MUT-1424).
 * Every write refetches what it moves: the cheque lists, and for a bounce the Owed and Received figures with them.
 */

/** Whether the `cheques` feature (CHEQUES, MUT-1443) is on for this person; off, there is no cheque block, filter or list. MUT-2420: a cheque's bank is a code from Israel's list, so a country without the list has none. */
export function useChequesOn(): boolean {
  const profile = useOptionalProfile();
  return useMeOrNull()?.user.features.includes('cheques') === true && offers(profile, 'BANK_LIST');
}

export const chequesKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'cheques', ...rest);

/** Every cheque still to clear in one direction, by maturity date (a profile holds a few dozen at most). */
export function useToClear(profileId: string, direction: ChequeDirection, enabled = true) {
  return useQuery({
    queryKey: chequesKey(profileId, 'to-clear', direction),
    queryFn: ({ signal }) => everyPage<ChequeRow>((cursor) => api.cheques(profileId, { direction, toClear: 'true', limit: 100, ...(cursor ? { cursor } : {}) }, signal)),
    enabled,
  });
}

/** MUT-2549: every cheque of one direction, settled ones too (the Cheques page and a supplier's page). */
export function useAllCheques(profileId: string, direction: ChequeDirection) {
  return useQuery({
    queryKey: chequesKey(profileId, 'all', direction),
    queryFn: ({ signal }) => everyPage<ChequeRow>((cursor) => api.cheques(profileId, { direction, limit: 100, ...(cursor ? { cursor } : {}) }, signal)),
  });
}

/** The same cheque recorded before (bank, branch, number together), for the duplicate warning; the account is compared by the caller. */
export function useSameCheques(profileId: string, same: { bankCode: string; branch: string; number: string } | null) {
  return useQuery({
    queryKey: chequesKey(profileId, 'same', same?.bankCode, same?.branch, same?.number),
    queryFn: ({ signal }) => api.cheques(profileId, { ...same!, limit: 20 }, signal).then((page) => page.items),
    enabled: same !== null,
    staleTime: 60_000,
  });
}

/** MUT-2216: one cheque, for the Owed it bounced into (its recorded reason, day and fee). */
export function useCheque(profileId: string, chequeId: string | null) {
  return useQuery({ queryKey: profileKey(profileId, 'cheque', chequeId ?? ''), queryFn: ({ signal }) => api.cheque(profileId, chequeId as string, signal), enabled: chequeId !== null, staleTime: 60_000, retry: false });
}

export function useReadCheque(profileId: string) {
  return useMutation({ mutationFn: (file: Blob) => api.readCheque(profileId, file) });
}

/** Deposit, clear, bounce, return, or the undo of a bounce or return. A bounce or return moves money, so the income figures refetch too. */
export function useChequeChange(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ chequeId, action, version, dueDate, body }: { chequeId: string; action: ChequeAction; version: number; dueDate?: string; body?: BounceChequeRequest }) => api.changeCheque(profileId, chequeId, action, version, dueDate, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: chequesKey(profileId) });
      invalidateIncome(queryClient, profileId);
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'bills') });
    },
  });
}

/** MUT-2057 (MUT-2216): the bank's return reasons for the bounce drawer; fetched when it opens, rarely changes. */
export function useChequeReturnReasons(profileId: string) {
  return useQuery({ queryKey: [...chequesKey(profileId), 'return-reasons'], queryFn: ({ signal }) => api.chequeReturnReasons(profileId, signal), staleTime: 60 * 60 * 1000 });
}

export function useCreateChequeBundle(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey, keepalive }: { body: ChequeBundleRequest; idempotencyKey: string; keepalive?: boolean }) => api.createChequeBundle(profileId, body, idempotencyKey, keepalive),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: chequesKey(profileId) });
      invalidateIncome(queryClient, profileId);
    },
  });
}

/** Emailed cheques waiting To confirm (received and unsorted ones), newest first; nothing is recorded until the person confirms. */
export function useToConfirm(profileId: string, enabled = true) {
  return useQuery({
    queryKey: chequesKey(profileId, 'to-confirm'),
    queryFn: ({ signal }) => api.chequeIntakes(profileId, signal).then((page): ChequeIntake[] => page.items),
    enabled,
  });
}

/** Confirm (records the payment and its cheque, so the income figures refetch) or Dismiss (records nothing). */
export function useResolveIntake(profileId: string) {
  const queryClient = useQueryClient();
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: chequesKey(profileId) });
    invalidateIncome(queryClient, profileId);
  };
  const confirm = useMutation({
    mutationFn: ({ intakeId, version, body }: { intakeId: string; version: number; body: ConfirmChequeIntakeRequest }) => api.confirmChequeIntake(profileId, intakeId, version, body),
    onSuccess: done,
  });
  const dismiss = useMutation({
    mutationFn: ({ intakeId, version }: { intakeId: string; version: number }) => api.dismissChequeIntake(profileId, intakeId, version),
    onSuccess: done,
  });
  return { confirm, dismiss };
}

/**
 * MUT-1825: the picture of an emailed cheque (its attachment), for the To confirm review. A signed link, fetched once per
 * open; null while it loads, when there is none, or when the file is not an image (a PDF is not previewed here).
 */
export function useIntakePhoto(profileId: string, imageFileId: string | null): string | null {
  const file = useQuery({
    queryKey: chequesKey(profileId, 'photo', imageFileId),
    queryFn: () => api.attachmentDownload(profileId, imageFileId!),
    enabled: imageFileId !== null,
    staleTime: 5 * 60_000,
  });
  return file.data && file.data.mimeType.startsWith('image/') ? file.data.url : null;
}

/** MUT-1424: a bill's payments with the cheque each was paid with (the bill's own read carries none); only while CHEQUES is on. */
export function useBillPaymentCheques(profileId: string, billId: string, enabled: boolean) {
  return useQuery({
    queryKey: chequesKey(profileId, 'bill', billId),
    queryFn: ({ signal }) => api.billPaymentsOf(profileId, billId, signal).then((page) => new Map<string, BillPayment>(page.items.map((p) => [p.id, p]))),
    enabled,
  });
}

/** "Add cheque details" on an older CHEQUE payment: records the cheque on it (the cheque lists and the bill refetch). */
export function useAttachBillPaymentCheque(profileId: string) {
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    mutationFn: ({ billPaymentId, cheque, version }: { billPaymentId: string; cheque: ChequeInput; version: number }): Promise<Cheque> => api.attachChequeToBillPayment(profileId, cheque, billPaymentId, version, attempt.keyFor({ cheque, version })),
    onSuccess: () => {
      attempt.succeeded();
      void queryClient.invalidateQueries({ queryKey: chequesKey(profileId) });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'bills') });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'bill') });
    },
  });
}

/** MUT-1827: "Add cheque details" on an older CHEQUE expense (paid directly): records the cheque on it (the cheque lists and the expense refetch). */
export function useAttachExpenseCheque(profileId: string) {
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    mutationFn: ({ expenseId, cheque, version }: { expenseId: string; cheque: ChequeInput; version: number }): Promise<Cheque> => api.attachChequeToExpense(profileId, cheque, expenseId, version, attempt.keyFor({ cheque, version })),
    onSuccess: () => {
      attempt.succeeded();
      void queryClient.invalidateQueries({ queryKey: chequesKey(profileId) });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expense') });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expenses') });
    },
  });
}

/** MUT-1827: a cheque's photo as a short-lived link, for the thumbnail on its payment's row; none while the cheque has no photo. */
export function useChequePhoto(profileId: string, imageFileId: string | null | undefined) {
  return useQuery({
    queryKey: chequesKey(profileId, 'photo', imageFileId),
    queryFn: () => api.attachmentDownload(profileId, imageFileId!),
    enabled: !!imageFileId,
    staleTime: 4 * 60_000,
    retry: false,
  });
}
