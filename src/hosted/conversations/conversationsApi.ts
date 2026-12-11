import { request } from '../api/client';

/**
 * MUT-1712 (MUT-1427 S2, ADR-508): the portal's side of accountant-client conversations (server routes of MUT-1711, behind
 * ACCOUNTANT_THREADS). Types mirror `server/src/routes/thread-schemas.ts`; they move to the generated `Schemas` once the
 * contract regenerates the OpenAPI file. Every route answers 404 while the flag is off, so nothing here is called then.
 */
export interface ConversationMessage {
  id: string;
  from: 'client' | 'accountant';
  mine: boolean;
  authorName: string | null;
  body: string;
  createdAt: string;
  /** The accountant's own message that went to many client books (shown on the accountant's side only). */
  broadcast?: boolean;
}

export interface ConversationSummary {
  id: string;
  kind: 'accountant';
  profileId: string;
  accountantUserId: string | null;
  accountantName: string | null;
  state: 'open' | 'ended';
  lastMessageAt: string;
  unread: boolean;
  /** The accountant's view: a client blocked them. */
  blocked?: boolean;
  /** The client's view: they blocked this accountant. */
  youBlocked?: boolean;
}

export interface Conversation extends ConversationSummary {
  messages: ConversationMessage[];
}

export interface ConversationList {
  threads: ConversationSummary[];
  nextCursor: string | null;
}

export interface InboxItem {
  id: string;
  profileId: string;
  profileName: string;
  lastMessageAt: string;
  unread: boolean;
  /** Who wrote last: `accountant` means waiting on the client. */
  lastFrom: 'client' | 'accountant';
}

export interface Inbox {
  threads: InboxItem[];
  nextCursor: string | null;
}

export interface WriteAnswer {
  message: ConversationMessage;
  deferredUntil: string | null;
}

const enc = encodeURIComponent;

export const conversationsApi = {
  list: (profileId: string, signal?: AbortSignal) => request<ConversationList>('GET', '/v1/threads', { query: { profileId, limit: 50 }, signal }),
  get: (id: string, signal?: AbortSignal) => request<Conversation>('GET', `/v1/threads/${enc(id)}`, { signal }),
  write: (id: string, body: string, idempotencyKey: string) => request<WriteAnswer>('POST', `/v1/threads/${enc(id)}/messages`, { body: { body }, idempotencyKey }),
  seen: (id: string) => request<void>('POST', `/v1/threads/${enc(id)}/seen`),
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
