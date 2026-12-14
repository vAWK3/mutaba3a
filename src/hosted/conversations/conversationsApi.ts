import { request, type Schemas } from '../api/client';

/**
 * MUT-1712 (MUT-1427 S2, ADR-508): the portal's side of accountant-client conversations (server routes of MUT-1711, behind
 * ACCOUNTANT_THREADS). Every route answers 404 while the flag is off, so nothing here is called then.
 * MUT-1732: the types are the generated contract's (`blocked`, `youBlocked`, `muted`, `lastFrom`, `broadcast` included),
 * and a client starts a conversation by grant (`startable`, POST /v1/threads).
 */
export type ConversationMessage = Schemas['ThreadMessage'];
export type ConversationSummary = Schemas['ThreadSummary'];
export type Conversation = Schemas['ThreadDetail'];
export type ConversationList = Schemas['ThreadList'];
export type StartableAccountant = Schemas['StartableAccountant'];
export type InboxItem = Schemas['AccountantInboxItem'];
export type Inbox = Schemas['AccountantInbox'];
export type WriteAnswer = Schemas['ThreadWriteResponse'];

const enc = encodeURIComponent;

export const conversationsApi = {
  list: (profileId: string, signal?: AbortSignal) => request<ConversationList>('GET', '/v1/threads', { query: { profileId, limit: 50 }, signal }),
  get: (id: string, signal?: AbortSignal) => request<Conversation>('GET', `/v1/threads/${enc(id)}`, { signal }),
  /** MUT-1952: `help` marks an Ask for help on a refused issue: the accountant's push is urgent (ADR-559). */
  write: (id: string, body: string, idempotencyKey: string, help?: Schemas['AskForHelp']) =>
    request<WriteAnswer>('POST', `/v1/threads/${enc(id)}/messages`, { body: { body, ...(help ? { help } : {}) }, idempotencyKey }),
  seen: (id: string) => request<void>('POST', `/v1/threads/${enc(id)}/seen`),
  /** MUT-1732: the client starts (or gets) the conversation with the accountant of this grant. */
  start: (profileId: string, grantId: string, idempotencyKey: string) => request<Conversation>('POST', '/v1/threads', { body: { profileId, grantId }, idempotencyKey }),
  block: (accountantUserId: string, blocked: boolean, idempotencyKey: string) =>
    request<{ accountantUserId: string; blocked: boolean }>(blocked ? 'POST' : 'DELETE', `/v1/me/accountant-message-blocks/${enc(accountantUserId)}`, { idempotencyKey }),
  inbox: (cursor: string | null, signal?: AbortSignal) => request<Inbox>('GET', '/v1/clients/threads', { query: { limit: 50, ...(cursor ? { cursor } : {}) }, signal }),
  /** The accountant's conversation with one client: opened when there is none yet (200 when it was there). */
  open: (profileId: string, idempotencyKey: string) => request<Conversation>('POST', `/v1/clients/${enc(profileId)}/threads`, { idempotencyKey }),
  getAsAccountant: (profileId: string, signal?: AbortSignal) => request<Conversation>('GET', `/v1/clients/${enc(profileId)}/threads`, { signal }),
  writeAsAccountant: (profileId: string, id: string, body: string, idempotencyKey: string) =>
    request<WriteAnswer>('POST', `/v1/clients/${enc(profileId)}/threads/${enc(id)}/messages`, { body: { body }, idempotencyKey }),
  seenAsAccountant: (profileId: string, id: string) => request<void>('POST', `/v1/clients/${enc(profileId)}/threads/${enc(id)}/seen`),
};
