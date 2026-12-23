import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { trackPortal } from '../analytics/portalAnalytics';
import { operatorReviewsApi, type NewReview, type OperatorReview, type ReviewStatus, type ReviewText } from './reviewsApi';

/** MUT-2271 (epic MUT-2250): the operator console's review queries, under `['operatorReviews']`. */
export const OPERATOR_REVIEWS_KEY = ['operatorReviews'] as const;
const listKey = (status: ReviewStatus | undefined) => [...OPERATOR_REVIEWS_KEY, 'list', status ?? 'all'] as const;
const itemKey = (id: string) => [...OPERATOR_REVIEWS_KEY, 'item', id] as const;
const REVIEWERS_KEY = [...OPERATOR_REVIEWS_KEY, 'reviewers'] as const;

export function useOperatorReviewList(status?: ReviewStatus) {
  return useQuery({ queryKey: listKey(status), queryFn: ({ signal }) => operatorReviewsApi.list(status ? { status } : {}, signal), retry: false, staleTime: 30_000 });
}

/** The desk's operator routes answer (they are mounted with the API's review desk; a 404 means not here). */
export function useReviewsOn(): boolean {
  const q = useQuery({ queryKey: REVIEWERS_KEY, queryFn: ({ signal }) => operatorReviewsApi.reviewers(signal), retry: false, staleTime: 5 * 60_000 });
  return q.isSuccess;
}

/** The tab's count: items at Changes asked, which wait for the operator (ux.md §1). */
export function useReviewsAttention(on: boolean): number {
  const q = useQuery({ queryKey: listKey('changes_asked'), queryFn: ({ signal }) => operatorReviewsApi.list({ status: 'changes_asked' }, signal), enabled: on, retry: false, staleTime: 60_000 });
  return q.data?.items.length ?? 0;
}

export function useOperatorReview(id: string | null) {
  return useQuery({ queryKey: itemKey(id ?? ''), queryFn: ({ signal }) => operatorReviewsApi.get(id!, signal), enabled: id !== null, retry: false });
}

export function useReviewerRoster() {
  return useQuery({ queryKey: REVIEWERS_KEY, queryFn: ({ signal }) => operatorReviewsApi.reviewers(signal), retry: false });
}

function useAfterWrite() {
  const queryClient = useQueryClient();
  return (item?: OperatorReview) => {
    if (item) queryClient.setQueryData(itemKey(item.id), item);
    void queryClient.invalidateQueries({ queryKey: [...OPERATOR_REVIEWS_KEY, 'list'] });
    void queryClient.invalidateQueries({ queryKey: REVIEWERS_KEY });
  };
}

export function useCreateReview() {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: NewReview; idempotencyKey: string }) => operatorReviewsApi.create(body, idempotencyKey),
    onSuccess: (item) => {
      void trackPortal('operator_review_created', { kind: item.kind });
      after(item);
    },
  });
}

export function useAddVersion(id: string) {
  const after = useAfterWrite();
  return useMutation({ mutationFn: ({ body, idempotencyKey }: { body: { body: ReviewText; whatChanged: ReviewText }; idempotencyKey: string }) => operatorReviewsApi.addVersion(id, body, idempotencyKey), onSuccess: after });
}

export function useMeetingAnswer(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: { versionId: string; optionKey?: string | null; text?: string | null; saidOn: string }; idempotencyKey: string }) => operatorReviewsApi.meetingAnswer(id, body, idempotencyKey),
    onSuccess: after,
  });
}

export function useCloseReview(id: string) {
  const after = useAfterWrite();
  return useMutation({ mutationFn: () => operatorReviewsApi.close(id), onSuccess: after });
}

export function useOperatorNote(id: string) {
  const after = useAfterWrite();
  return useMutation({ mutationFn: ({ body, idempotencyKey }: { body: string; idempotencyKey: string }) => operatorReviewsApi.note(id, body, idempotencyKey), onSuccess: after });
}

export function useSetReviewer() {
  const after = useAfterWrite();
  return useMutation({ mutationFn: ({ userId, on }: { userId: string; on: boolean }) => operatorReviewsApi.setReviewer(userId, on), onSuccess: () => after() });
}
