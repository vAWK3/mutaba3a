import { request, type Schemas } from '../api/client';
import type { SupportCategory } from './categories';
import type { SupportContextPack } from './contextPack';

/**
 * MUT-1384: the person's side of the support desk (MUT-1240, ADR-470). Every route answers 404 while the desk is off;
 * the portal shows no door then (`useSupportEnabled`). The signed-out ask goes over the network even in local mode
 * (`support/public` is in the client's always-remote list).
 */

export type SupportThread = Schemas['PersonSupportThread'];
export type SupportThreadList = Schemas['PersonSupportThreadList'];
export type SupportThreadRow = SupportThreadList['threads'][number];
export type SupportMessage = SupportThread['messages'][number];
export type SupportCall = Schemas['PersonSupportCall'];

export const SUPPORT_PAGE_SIZE = 20;

export interface NewThread {
  category: SupportCategory;
  body: string;
  context: SupportContextPack | null;
  profileId?: string;
}

export interface PublicAsk {
  email: string;
  category: SupportCategory;
  body: string;
  locale: 'ar' | 'en' | 'he';
  context: { platform: 'web'; appVersion: string } | null;
  turnstileToken: string;
}

const thread = (id: string) => `/v1/support/threads/${encodeURIComponent(id)}`;

export const supportApi = {
  open: (body: NewThread, idempotencyKey: string) => request<SupportThread>('POST', '/v1/support/threads', { body, idempotencyKey }),
  list: (cursor: string | null, signal?: AbortSignal) =>
    request<SupportThreadList>('GET', '/v1/support/threads', { query: { limit: SUPPORT_PAGE_SIZE, ...(cursor ? { cursor } : {}) }, signal }),
  get: (id: string, signal?: AbortSignal) => request<SupportThread>('GET', thread(id), { signal }),
  write: (id: string, body: string, idempotencyKey: string) => request<SupportThread>('POST', `${thread(id)}/messages`, { body: { body }, idempotencyKey }),
  /** MUT-1245: pick one of a callback offer's times and confirm the number; the pick is the booking. */
  pickCall: (id: string, callId: string, slotAt: string, phone: string) => request<SupportThread>('POST', `${thread(id)}/calls/${encodeURIComponent(callId)}/pick`, { body: { slotAt, phone } }),
  seen: (id: string) => request<void>('POST', `${thread(id)}/seen`),
  askSignedOut: (body: PublicAsk) => request<Schemas['PublicSupportResponse']>('POST', '/v1/support/public', { body }),
};
