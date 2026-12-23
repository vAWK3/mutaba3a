import { request, type Schemas } from '../api/client';
import type { WriteAnswer } from '../conversations/conversationsApi';
import type { InquiryReason, InquirySubject, InquiryThread } from './inquiryRules';

const enc = encodeURIComponent;
const subjectQuery = (subject: InquirySubject) => ({ subjectType: subject.type, subjectId: subject.id });

/** The routes of MUT-1563; answers and files go through the conversation's own (conversationsApi). */
export const inquiriesApi = {
  forOwner: (profileId: string, subject: InquirySubject, signal?: AbortSignal) => request<Schemas['InquiryList']>('GET', '/v1/inquiries', { query: { profileId, ...subjectQuery(subject) }, signal }),
  forAccountant: (profileId: string, subject: InquirySubject, signal?: AbortSignal) => request<Schemas['InquiryList']>('GET', `/v1/clients/${enc(profileId)}/inquiries`, { query: subjectQuery(subject), signal }),
  ask: (profileId: string, subject: InquirySubject, reasons: InquiryReason[], text: string, idempotencyKey: string) =>
    request<WriteAnswer>('POST', `/v1/clients/${enc(profileId)}/inquiries`, { body: { ...subjectQuery(subject), reasons, text }, idempotencyKey }),
  close: (profileId: string, threadId: string) => request<InquiryThread>('POST', `/v1/clients/${enc(profileId)}/inquiries/${enc(threadId)}/close`),
  answer: (threadId: string, body: Schemas['ClientThreadMessageRequest'], idempotencyKey: string) => request<WriteAnswer>('POST', `/v1/threads/${enc(threadId)}/messages`, { body, idempotencyKey }),
};
