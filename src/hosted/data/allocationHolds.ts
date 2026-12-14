import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, request, type Schemas } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-1952 part 2 (ADR-560): the portal's side of a held allocation number. The owner's issue drawer reads its own holds
 * (so a reload still finds them, and the accountant's approval shows), may only cancel, and sends the issue again once the
 * accountant approved. The accountant's desk lists a client's open holds and decides: issue without a number (an approval,
 * the owner's client then re-sends), cancel, or ask the Tax Authority for a review. Both answer 404 on a server with no
 * Tax Authority connection: read as no holds.
 */
export type AllocationHold = Schemas['AllocationHold'];
export type HoldChoice = 'CONTINUE' | 'CANCEL' | 'FURTHER_OBJECTION';

const enc = encodeURIComponent;

export const holdsApi = {
  mine: (profileId: string, signal?: AbortSignal) => request<Schemas['AllocationHoldList']>('GET', '/v1/issuing/allocation-holds', { profileId, signal }),
  /** The owner's one choice: abandon the invoice at the Tax Authority (204). */
  cancel: (profileId: string, heldKey: string) => request<void>('POST', '/v1/issuing/allocation-decisions', { profileId, body: { heldKey, choice: 'CANCEL' }, idempotencyKey: crypto.randomUUID() }),
  forClient: (profileId: string, signal?: AbortSignal) => request<Schemas['ClientAllocationHoldList']>('GET', `/v1/clients/${enc(profileId)}/allocation-holds`, { signal }),
  decide: (profileId: string, heldKey: string, choice: HoldChoice) =>
    request<AllocationHold>('POST', `/v1/clients/${enc(profileId)}/allocation-holds/${enc(heldKey)}/decision`, { body: { choice }, idempotencyKey: crypto.randomUUID() }),
};

export const HOLDS_POLL_MS = 30_000;
const holdsKey = (profileId: string) => profileKey(profileId, 'allocation-holds', 'mine');
const clientHoldsKey = (profileId: string) => ['client-allocation-holds', profileId] as const;

const noHolds = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 402);

/** The profile's own holds. Asked while the drawer has a reason (a held refusal, or an automatic number); 404 is none. */
export function useOwnHolds(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: holdsKey(profileId),
    enabled,
    retry: false,
    refetchInterval: HOLDS_POLL_MS,
    queryFn: async ({ signal }): Promise<AllocationHold[]> => {
      try {
        return (await holdsApi.mine(profileId, signal)).holds;
      } catch (error) {
        if (noHolds(error)) return [];
        throw error;
      }
    },
  });
}

export function useCancelHold(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (heldKey: string) => holdsApi.cancel(profileId, heldKey),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: holdsKey(profileId) }),
  });
}

/** A client's open holds for the accountant's desk (404 and 402 read as none: not asked, or past the free client books). */
export function useClientHolds(profileId: string) {
  return useQuery({
    queryKey: clientHoldsKey(profileId),
    retry: false,
    refetchInterval: HOLDS_POLL_MS,
    queryFn: async ({ signal }): Promise<Schemas['ClientAllocationHoldList']> => {
      try {
        return await holdsApi.forClient(profileId, signal);
      } catch (error) {
        if (noHolds(error)) return { holds: [], canWrite: false };
        throw error;
      }
    },
  });
}

export function useDecideHold(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ heldKey, choice }: { heldKey: string; choice: HoldChoice }) => holdsApi.decide(profileId, heldKey, choice),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: clientHoldsKey(profileId) }),
  });
}

/** What the drawer knows of its draft, to find the hold it belongs to after a reload: the type, the date, the currency and the total. */
export interface DraftSummary {
  docType: string;
  documentDate: string;
  currency: string;
  /** The preview's gross, a decimal string with two decimals. */
  gross: string | null;
  /** MUT-2004: the entry the drawer issues for, when it was opened from one. */
  entry?: { kind: 'owed' | 'received'; id: string } | null;
}

const minorOf = (decimal: string): string => decimal.replace('.', '').replace(/^0+(?=\d)/, '');

/**
 * The accountant-approved hold that is this draft: same key as the held refusal of this session, else (MUT-2004) the hold of
 * the drawer's entry, else, for a hold that names no entry (made before MUT-2004), same type, date, currency and total.
 */
export function approvedHoldFor(holds: readonly AllocationHold[] | undefined, draft: DraftSummary, heldKey: string | null): AllocationHold | null {
  const approved = (holds ?? []).filter((h) => h.status === 'CONTINUE_APPROVED' && h.decidedVia === 'ACCOUNTANT');
  const byKey = heldKey ? approved.find((h) => h.heldKey === heldKey) : undefined;
  if (byKey) return byKey;
  const entry = draft.entry;
  const byEntry = entry ? approved.find((h) => h.entry?.kind === entry.kind && h.entry.id === entry.id && !h.entry.shareOf) : undefined;
  if (byEntry) return byEntry;
  if (draft.gross === null) return null;
  return approved.find((h) => !h.entry && h.docType === draft.docType && h.documentDate === draft.documentDate && h.currency === draft.currency && minorOf(h.grossMinor) === minorOf(draft.gross!)) ?? null;
}
