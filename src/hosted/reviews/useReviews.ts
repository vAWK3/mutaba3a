import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { trackPortal, type ReviewDeskEvent } from '../analytics/portalAnalytics';
import type { Me } from '../api/client';
import { ME_KEY, useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { reviewsApi, type DecisionRequest, type ReviewDetail, type ReviewText } from './reviewsApi';

/** MUT-2270 (epic MUT-2250): the reviewer's queries. Keys under `['reviews']`; the operator's are under `['operatorReviews']`. */
export const REVIEWS_KEY = ['reviews'] as const;
export const reviewListKey = (status: 'open' | 'done') => [...REVIEWS_KEY, 'list', status] as const;
export const reviewItemKey = (id: string) => [...REVIEWS_KEY, 'item', id] as const;
export const REVIEWER_PROFILE_KEY = [...REVIEWS_KEY, 'profile'] as const;

/** `/v1/me.reviewer` (MUT-2258): present only for a reviewer with the desk on for him. */
export function reviewerOf(me: Me | null | undefined): { open: number } | null {
  const r = (me as (Me & { reviewer?: { open?: unknown } }) | null | undefined)?.reviewer;
  return r && typeof r.open === 'number' ? { open: r.open } : null;
}

export function useIsReviewer(): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  return !local && reviewerOf(me) !== null;
}

export function trackReviewDesk(event: ReviewDeskEvent, properties: Record<string, unknown>): void {
  void trackPortal(event, properties);
}

export function useReviewList(status: 'open' | 'done', on = true) {
  return useQuery({ queryKey: reviewListKey(status), queryFn: ({ signal }) => reviewsApi.list(status, signal), enabled: on, retry: false, staleTime: 30_000 });
}

export function useReviewItem(id: string | null) {
  return useQuery({ queryKey: reviewItemKey(id ?? ''), queryFn: ({ signal }) => reviewsApi.get(id!, signal), enabled: id !== null, retry: false });
}

export function useReviewerProfile(on = true) {
  return useQuery({ queryKey: REVIEWER_PROFILE_KEY, queryFn: ({ signal }) => reviewsApi.profile(signal), enabled: on, retry: false, staleTime: 60_000 });
}

function useRefreshAfter() {
  const queryClient = useQueryClient();
  return (detail?: ReviewDetail) => {
    if (detail) queryClient.setQueryData(reviewItemKey(detail.id), detail);
    void queryClient.invalidateQueries({ queryKey: [...REVIEWS_KEY, 'list'] });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  };
}

/** A decision; the idempotency key is the caller's, so a retry of the same tap never decides twice. */
export function useDecide(itemId: string) {
  const refresh = useRefreshAfter();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: DecisionRequest; idempotencyKey: string }) => reviewsApi.decide(itemId, body, idempotencyKey),
    onSuccess: (detail) => refresh(detail),
  });
}

export function useWithdraw(itemId: string) {
  const refresh = useRefreshAfter();
  return useMutation({ mutationFn: (decisionId: string) => reviewsApi.withdraw(itemId, decisionId), onSuccess: (detail) => refresh(detail) });
}

export function useReviewNote(itemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: string; idempotencyKey: string }) => reviewsApi.note(itemId, body, idempotencyKey),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: reviewItemKey(itemId) }),
  });
}

export function usePutReviewerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { names: ReviewText; titles: ReviewText | null }) => reviewsApi.putProfile(body),
    onSuccess: (profile) => queryClient.setQueryData(REVIEWER_PROFILE_KEY, profile),
  });
}

/** Marks the item read once it is on screen (the daily mail stops counting it as new). */
export function useMarkSeen() {
  return useMutation({ mutationFn: (id: string) => reviewsApi.seen(id) });
}
