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
/** MUT-1999 (S4b): the file on a message, and a document already in MTB3A that can be sent as one. */
export type ThreadFile = NonNullable<Schemas['ThreadFile']>;
export type FileSourceItem = Schemas['FileSourceItem'];
export type FileSourcePage = Schemas['FileSourcePage'];
export type FileSourceKind = Schemas['FileSourceKind'];
export type ThreadFileUpload = Schemas['ThreadFileUploadResponse'];
export type ThreadFileDownload = Schemas['AttachmentDownload'];

/** The thread's own routes, by side: the client's under /v1/threads, the accountant's under /v1/clients/{profile}/threads. */
export type ThreadRef = { side: 'client'; threadId: string } | { side: 'accountant'; profileId: string; threadId: string };

const enc = encodeURIComponent;
/** MUT-1564: the server lists questions about a record only when asked. */
const WITH_QUESTIONS = { kinds: 'accountant,document_inquiry' } as const;

const threadBase = (ref: ThreadRef) => (ref.side === 'client' ? `/v1/threads/${enc(ref.threadId)}` : `/v1/clients/${enc(ref.profileId)}/threads/${enc(ref.threadId)}`);

export const conversationsApi = {
  list: (profileId: string, signal?: AbortSignal, questions = false) => request<ConversationList>('GET', '/v1/threads', { query: { profileId, limit: 50, ...(questions ? WITH_QUESTIONS : {}) }, signal }),
  get: (id: string, signal?: AbortSignal) => request<Conversation>('GET', `/v1/threads/${enc(id)}`, { signal }),
  /** MUT-1952: `help` marks an Ask for help on a refused issue: the accountant's push is urgent (ADR-559). */
  write: (id: string, body: string, idempotencyKey: string, help?: Schemas['AskForHelp'], fileId?: string) =>
    request<WriteAnswer>('POST', `/v1/threads/${enc(id)}/messages`, { body: { body, ...(help ? { help } : {}), ...(fileId ? { fileId } : {}) }, idempotencyKey }),
  seen: (id: string) => request<void>('POST', `/v1/threads/${enc(id)}/seen`),
  /** MUT-1732: the client starts (or gets) the conversation with the accountant of this grant. */
  start: (profileId: string, grantId: string, idempotencyKey: string) => request<Conversation>('POST', '/v1/threads', { body: { profileId, grantId }, idempotencyKey }),
  block: (accountantUserId: string, blocked: boolean, idempotencyKey: string) =>
    request<{ accountantUserId: string; blocked: boolean }>(blocked ? 'POST' : 'DELETE', `/v1/me/accountant-message-blocks/${enc(accountantUserId)}`, { idempotencyKey }),
  inbox: (cursor: string | null, signal?: AbortSignal, questions = false) => request<Inbox>('GET', '/v1/clients/threads', { query: { limit: 50, ...(cursor ? { cursor } : {}), ...(questions ? WITH_QUESTIONS : {}) }, signal }),
  /** The accountant's conversation with one client: opened when there is none yet (200 when it was there). */
  open: (profileId: string, idempotencyKey: string) => request<Conversation>('POST', `/v1/clients/${enc(profileId)}/threads`, { idempotencyKey }),
  getAsAccountant: (profileId: string, signal?: AbortSignal) => request<Conversation>('GET', `/v1/clients/${enc(profileId)}/threads`, { signal }),
  writeAsAccountant: (profileId: string, id: string, body: string, idempotencyKey: string, fileId?: string) =>
    request<WriteAnswer>('POST', `/v1/clients/${enc(profileId)}/threads/${enc(id)}/messages`, { body: { body, ...(fileId ? { fileId } : {}) }, idempotencyKey }),
  seenAsAccountant: (profileId: string, id: string) => request<void>('POST', `/v1/clients/${enc(profileId)}/threads/${enc(id)}/seen`),
  /** MUT-1999: a message's file, upload side: start (signed PUT) then complete; the bytes go straight to the bucket. */
  startFile: (ref: ThreadRef, file: { filename: string; mimeType: ThreadFile['mimeType']; sizeBytes: number }) => request<ThreadFileUpload>('POST', `${threadBase(ref)}/files`, { body: file }),
  completeFile: (ref: ThreadRef, fileId: string) => request<ThreadFile>('POST', `${threadBase(ref)}/files/${enc(fileId)}/complete`),
  /** MUT-1999: a signed URL for a file of the thread (422 ATTACHMENT_NOT_READY with `state` while it is being checked). */
  fileDownload: (ref: ThreadRef, fileId: string, disposition: 'inline' | 'attachment') => request<ThreadFileDownload>('GET', `${threadBase(ref)}/files/${enc(fileId)}/download`, { query: { disposition } }),
  /** MUT-1999: the documents already in MTB3A the person can send (the thread's profile's clean receipts, bills, invoices). */
  fileSources: (ref: ThreadRef, cursor: string | null, signal?: AbortSignal) => request<FileSourcePage>('GET', `${threadBase(ref)}/file-sources`, { query: { limit: 20, ...(cursor ? { cursor } : {}) }, signal }),
  /** MUT-1999: one of them as a READY, already-checked file to send with `fileId`. */
  fileFromSource: (ref: ThreadRef, sourceId: string) => request<ThreadFile>('POST', `${threadBase(ref)}/files/from-source`, { body: { sourceId } }),
};
