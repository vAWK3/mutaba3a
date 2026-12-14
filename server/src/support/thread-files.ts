import { randomUUID } from 'node:crypto';
import { validationError } from '../agreements/compose.js';
import { checkFile, isDownloadable, threadFileStorageKey, type AttachmentMimeType, type DownloadDisposition } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import { clientSideOf } from './kinds/accountant.js';
import { checkNotBlocked } from './kinds/accountant-rules.js';
import type { ThreadAccess } from './kinds/policy.js';
import type { ConversationThreadRecord, SupportMessageFileRecord } from './records.js';
import type { ThreadDeps } from './threads.js';

/**
 * MUT-1714 (MUT-1427 S4a, ADR-508 amendment): the file on a conversation message. Free of HTTP; the thread routes call it
 * after the policy has said who the caller is in the thread (not a participant: 404 before anything here runs).
 *
 *   start      a PENDING_UPLOAD row and a signed PUT URL (checkFile: pdf, jpeg, png, 10 MB, a safe name). Only a participant
 *              who may write: an ended thread is 409 THREAD_ENDED, a client's block of the accountant is 403 THREAD_BLOCKED.
 *   complete   the object verified in storage (verifyUploadedObject), the row READY, the scan clock started. The uploader's.
 *   download   a signed URL, only for a READY file scanned CLEAN (isDownloadable) the other side may see: it is on a sent
 *              message (the uploader may also open their own unsent file). Anything else: 404, or 422 ATTACHMENT_NOT_READY
 *              with the state.
 * The file's name is personal data: never logged, never in an audit row.
 */
export interface ThreadFileDeps extends ThreadDeps {
  /** Null: the deployment has no attachments bucket, and every file operation answers 503. */
  storage: AttachmentStorage | null;
  urlTtlSeconds: number;
  /** MUT-56: false while ATTACHMENT_SCAN is off (a READY file is then served without a verdict). */
  scanning: boolean;
}

/** What a message shows of its file: `checking` until the scan says CLEAN, `blocked` when it did not (INFECTED or FAILED). */
export type ThreadFileState = 'checking' | 'ready' | 'blocked';

export interface ThreadFileView {
  id: string;
  filename: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
  state: ThreadFileState;
}

export function threadFileState(file: Pick<SupportMessageFileRecord, 'status' | 'scanStatus'>, scanning: boolean): ThreadFileState {
  if (file.status === 'READY' && (file.scanStatus === 'INFECTED' || file.scanStatus === 'FAILED') && scanning) return 'blocked';
  return isDownloadable(file, scanning) ? 'ready' : 'checking';
}

export function threadFileView(file: SupportMessageFileRecord, scanning: boolean): ThreadFileView {
  return { id: file.id, filename: file.filename, mimeType: file.mimeType as AttachmentMimeType, sizeBytes: file.sizeBytes, state: threadFileState(file, scanning) };
}

export interface SignedThreadFileUpload {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

function requireStorage(deps: ThreadFileDeps): AttachmentStorage {
  if (!deps.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
  return deps.storage;
}

/** Who may add a file: the same people, with the same refusals, as may write a message (rate and cadence apply to the message). */
async function assertMayWrite(deps: ThreadDeps, thread: ConversationThreadRecord, access: ThreadAccess, userId: string): Promise<void> {
  if (access.write === 'ended') throw new ApiError('THREAD_ENDED', 'This conversation has ended');
  if (access.side === 'accountant') await checkNotBlocked(deps.resolver.store, userId, await clientSideOf(deps.resolver, thread.organizationId));
}

export async function startThreadFile(
  deps: ThreadFileDeps,
  thread: ConversationThreadRecord,
  access: ThreadAccess,
  input: { userId: string; filename: string; mimeType: string; sizeBytes: number; now: Date },
): Promise<{ file: SupportMessageFileRecord; upload: SignedThreadFileUpload }> {
  const storage = requireStorage(deps);
  await assertMayWrite(deps, thread, access, input.userId);
  const check = checkFile(input);
  if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
  const id = randomUUID();
  const file = await deps.store.support.startThreadFile({ id, threadId: thread.id, organizationId: thread.organizationId, uploadedByUserId: input.userId, filename: input.filename, mimeType: input.mimeType, sizeBytes: input.sizeBytes, storageKey: threadFileStorageKey(thread.organizationId, id), at: input.now });
  const signed = await storage.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: deps.urlTtlSeconds, now: input.now });
  return { file, upload: { url: signed.url, method: 'PUT', headers: signed.headers, expiresAt: signed.expiresAt.toISOString() } };
}

/** A file in this thread that the caller uploaded; anything else is 404. */
async function ownFile(deps: ThreadDeps, thread: ConversationThreadRecord, userId: string, fileId: string): Promise<SupportMessageFileRecord> {
  const file = await deps.store.support.getThreadFile(fileId);
  if (!file || file.threadId !== thread.id || file.uploadedByUserId !== userId) throw notFound();
  return file;
}

export async function completeThreadFile(deps: ThreadFileDeps, thread: ConversationThreadRecord, input: { userId: string; fileId: string; now: Date }): Promise<SupportMessageFileRecord> {
  const storage = requireStorage(deps);
  const file = await ownFile(deps, thread, input.userId, input.fileId);
  if (file.status === 'READY') return file;
  // Storage first, outside any transaction: no network I/O under a database lock.
  const { generation } = await verifyUploadedObject(storage, file);
  const done = await deps.store.support.completeThreadFile({ threadId: thread.id, id: file.id, generation, at: input.now });
  if (!done) throw notFound();
  return done;
}

export async function downloadThreadFile(
  deps: ThreadFileDeps,
  thread: ConversationThreadRecord,
  input: { userId: string; fileId: string; disposition: DownloadDisposition; now: Date },
): Promise<{ url: string; expiresAt: string; file: SupportMessageFileRecord }> {
  const storage = requireStorage(deps);
  const file = await deps.store.support.getThreadFile(input.fileId);
  // The other side sees a file only once it is on a sent message; the uploader also sees their own unsent one.
  if (!file || file.threadId !== thread.id || (file.messageId === null && file.uploadedByUserId !== input.userId)) throw notFound();
  if (!isDownloadable(file, deps.scanning)) throw validationError('ATTACHMENT_NOT_READY', 'The file is not ready', { state: threadFileState(file, deps.scanning) });
  const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: deps.urlTtlSeconds, now: input.now, disposition: input.disposition, generation: file.objectGeneration ?? null });
  return { url: signed.url, expiresAt: signed.expiresAt.toISOString(), file };
}
