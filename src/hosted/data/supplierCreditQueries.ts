import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, type ApplySupplierCreditRequest, type CreateSupplierCreditRequest, type Currency } from '../api/client';
import type { CreditOverrides } from './supplierCreditRules';
import { profileKey, useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';

/**
 * MUT-1809 (epic MUT-1402, ADR-529): the portal's supplier-credit reads and writes. The switch is the server's
 * (`supplier_credits` in /v1/me features, SUPPLIER_CREDITS); signed out nothing is asked (bills and To review are server
 * records, not on this device). A credit moves bills, expenses, To review and the receipts library, so a write refreshes
 * the profile's reads, as To review's writes do.
 */

const STALE_MS = 15_000;

export const SUPPLIER_CREDITS_FEATURE = 'supplier_credits';

/** Whether this person's server has supplier credits on: signed in, and `/v1/me` names it. */
export function useSupplierCreditsOn(): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  return !local && me?.user.features.includes(SUPPLIER_CREDITS_FEATURE) === true;
}

export const creditsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'supplier-credits', ...rest);

/** Where a credit note probably belongs (never applied by itself). */
export function useCreditSuggestions(profileId: string, receiptId: string | undefined, enabled: boolean, overrides?: CreditOverrides | null) {
  return useQuery({
    queryKey: creditsKey(profileId, 'suggest', receiptId ?? '', overrides ?? null),
    queryFn: () => api.supplierCreditSuggest(profileId, { receiptId: receiptId ?? '', ...(overrides ?? {}) }),
    enabled: enabled && Boolean(receiptId),
    staleTime: STALE_MS,
  });
}

/** MUT-1826: the profile's open bills in one currency (the "Other bill…" picker narrows them to the supplier). */
export function useOpenBills(profileId: string, currency: Currency | null, enabled: boolean) {
  return useQuery({
    queryKey: creditsKey(profileId, 'open-bills', currency ?? ''),
    queryFn: () => api.bills(profileId, { status: 'OPEN', currency: currency ?? 'ILS', limit: 100 }),
    select: (page) => page.items,
    enabled: enabled && currency !== null,
    staleTime: STALE_MS,
  });
}

/** The supplier's credits with something left, in one currency: what the bill drawer's Apply credit pane lists. */
export function useOpenCredits(profileId: string, vendorId: string | null | undefined, currency: Currency, enabled: boolean) {
  return useQuery({
    queryKey: creditsKey(profileId, 'open', vendorId ?? '', currency),
    queryFn: () => api.supplierCredits(profileId, { vendorId: vendorId ?? '', currency, status: 'OPEN' }),
    select: (page) => page.items,
    enabled: enabled && Boolean(vendorId),
    staleTime: STALE_MS,
  });
}

/** After a credit write: everything a credit moves (bills and their outstanding, expenses, To review, receipts). */
export function invalidateCredits(queryClient: QueryClient, profileId: string) {
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
}

/** The credit from a credit note, applied now (`apply`) or kept open on the supplier. */
export function useCreateSupplierCredit(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateSupplierCreditRequest; idempotencyKey: string }) => api.createSupplierCredit(profileId, body, idempotencyKey),
    onSettled: () => invalidateCredits(queryClient, profileId),
  });
}

/** Part of a credit set against a bill (the Apply credit pane). */
export function useApplySupplierCredit(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ creditId, body, version, idempotencyKey }: { creditId: string; body: ApplySupplierCreditRequest; version: number; idempotencyKey: string }) =>
      api.applySupplierCredit(profileId, creditId, body, version, idempotencyKey),
    onSettled: () => invalidateCredits(queryClient, profileId),
  });
}

/** Keep as credit on a credit applied in part: its credit note leaves To review (MUT-1826). */
export function useKeepSupplierCredit(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ creditId }: { creditId: string }) => api.keepSupplierCredit(profileId, creditId),
    onSettled: () => invalidateCredits(queryClient, profileId),
  });
}

/** Undo: the bill or expense owes it again, the credit has it back; the application row stays (MUT-566). */
export function useReverseSupplierCredit(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ creditId, applicationId }: { creditId: string; applicationId: string }) => api.reverseSupplierCredit(profileId, creditId, applicationId),
    onSettled: () => invalidateCredits(queryClient, profileId),
  });
}
