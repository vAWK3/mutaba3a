import { request } from '../api/client';

/**
 * MUT-2270, MUT-2271 (epic MUT-2250, ADR-661): the review desk's API, the reviewer's routes (`/v1/reviews`) and the
 * operator's (`/v1/operator/reviews`, `/v1/operator/reviewers`). Shapes mirror server/src/reviews/schemas.ts.
 */
export type ReviewLocale = 'he' | 'ar' | 'en';
export type ReviewText = Partial<Record<ReviewLocale, string>>;
export type ReviewStatus = 'open' | 'to_confirm' | 'answered' | 'approved' | 'changes_asked' | 'closed';
export type ReviewKind = 'question' | 'content';
export type ReviewContentKind = 'help_page' | 'post' | 'calculator';
export type ReviewOutcome = 'answered' | 'approved' | 'changes_asked' | 'confirmed' | 'corrected';

export interface ReviewOption {
  key: string;
  label: ReviewText;
}
export interface ReviewFile {
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}
export interface ReviewVersion {
  id: string;
  n: number;
  body: ReviewText;
  whatChanged: ReviewText | null;
  files: ReviewFile[];
  contentHash: string;
  sentAt: string | null;
}
export interface ReviewerPublic {
  names: ReviewText;
  titles: ReviewText;
}
export interface ReviewDecision {
  id: string;
  versionId: string;
  versionN: number;
  outcome: ReviewOutcome;
  source: 'reviewer' | 'meeting';
  optionKey: string | null;
  text: string | null;
  saidOn: string | null;
  reviewer: ReviewerPublic | null;
  at: string;
  withdrawn: boolean;
}
export interface ReviewNote {
  id: string;
  from: 'reviewer' | 'operator';
  authorName: string | null;
  mine: boolean;
  body: string;
  at: string;
}
export interface ReviewSummary {
  id: string;
  kind: ReviewKind;
  contentKind: ReviewContentKind | null;
  title: ReviewText;
  status: ReviewStatus;
  versionN: number | null;
  waitingSince: string;
}
export interface ReviewDetail extends ReviewSummary {
  contextUrl: string | null;
  options: ReviewOption[];
  versions: ReviewVersion[];
  decisions: ReviewDecision[];
  notes: ReviewNote[];
}
export interface OperatorReview extends ReviewDetail {
  ticketKey: string | null;
  reviewerUserId: string | null;
  createdVia: 'operator' | 'agent';
  closedAt: string | null;
}
export interface ReviewList {
  items: ReviewSummary[];
  nextCursor: string | null;
}
export interface OperatorReviewList {
  items: Array<ReviewSummary & { ticketKey: string | null; reviewerUserId: string | null }>;
  nextCursor: string | null;
  /** Until when the passkey step-up lets operator writes through (null: the next write asks). */
  stepUpUntil?: string | null;
}
export interface ReviewerProfile {
  names: ReviewText;
  titles: ReviewText;
  consentedAt: string | null;
}
export interface ReviewerRoster {
  reviewers: Array<{ userId: string; name: string | null; email: string | null; reviewerAt: string; profile: ReviewerProfile | null; open: number }>;
  stepUpUntil: string | null;
}
export interface DecisionRequest {
  versionId: string;
  outcome: ReviewOutcome;
  optionKey?: string | null;
  text?: string | null;
}
export interface NewReview {
  kind: ReviewKind;
  contentKind?: ReviewContentKind | null;
  title: ReviewText;
  body: ReviewText;
  options?: ReviewOption[];
  contextUrl?: string | null;
  ticketKey?: string | null;
  reviewerUserId?: string;
}

const enc = encodeURIComponent;

export const reviewsApi = {
  list: (status: 'open' | 'done', signal?: AbortSignal) => request<ReviewList>('GET', '/v1/reviews', { query: { status, limit: 100 }, signal }),
  get: (id: string, signal?: AbortSignal) => request<ReviewDetail>('GET', `/v1/reviews/${enc(id)}`, { signal }),
  decide: (id: string, body: DecisionRequest, idempotencyKey: string) => request<ReviewDetail>('POST', `/v1/reviews/${enc(id)}/decisions`, { body, idempotencyKey }),
  withdraw: (id: string, decisionId: string) => request<ReviewDetail>('DELETE', `/v1/reviews/${enc(id)}/decisions/${enc(decisionId)}`),
  seen: (id: string) => request<void>('POST', `/v1/reviews/${enc(id)}/seen`),
  note: (id: string, body: string, idempotencyKey: string) => request<ReviewNote>('POST', `/v1/reviews/${enc(id)}/notes`, { body: { body }, idempotencyKey }),
  profile: (signal?: AbortSignal) => request<ReviewerProfile>('GET', '/v1/reviews/me/profile', { signal }),
  putProfile: (body: { names: ReviewText; titles: ReviewText | null }) => request<ReviewerProfile>('PUT', '/v1/reviews/me/profile', { body }),
};

export const operatorReviewsApi = {
  list: (query: { status?: ReviewStatus; reviewerUserId?: string }, signal?: AbortSignal) => request<OperatorReviewList>('GET', '/v1/operator/reviews', { query: { ...query, limit: 100 }, signal }),
  get: (id: string, signal?: AbortSignal) => request<OperatorReview>('GET', `/v1/operator/reviews/${enc(id)}`, { signal }),
  create: (body: NewReview, idempotencyKey: string) => request<OperatorReview>('POST', '/v1/operator/reviews', { body, idempotencyKey }),
  addVersion: (id: string, body: { body: ReviewText; whatChanged: ReviewText }, idempotencyKey: string) => request<OperatorReview>('POST', `/v1/operator/reviews/${enc(id)}/versions`, { body, idempotencyKey }),
  meetingAnswer: (id: string, body: { versionId: string; optionKey?: string | null; text?: string | null; saidOn: string }, idempotencyKey: string) =>
    request<OperatorReview>('POST', `/v1/operator/reviews/${enc(id)}/meeting-answer`, { body, idempotencyKey }),
  close: (id: string) => request<OperatorReview>('POST', `/v1/operator/reviews/${enc(id)}/close`),
  note: (id: string, body: string, idempotencyKey: string) => request<OperatorReview>('POST', `/v1/operator/reviews/${enc(id)}/notes`, { body: { body }, idempotencyKey }),
  reviewers: (signal?: AbortSignal) => request<ReviewerRoster>('GET', '/v1/operator/reviewers', { signal }),
  setReviewer: (userId: string, on: boolean) => request<unknown>(on ? 'PUT' : 'DELETE', `/v1/operator/reviewers/${enc(userId)}`),
};
