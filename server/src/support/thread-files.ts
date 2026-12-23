import { randomUUID } from 'node:crypto';
import { validationError } from '../agreements/compose.js';
import { checkFile, isDownloadable, threadFileStorageKey, type AttachmentMimeType, type DownloadDisposition } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import type { RateLimiter } from '../rate-limit.js';
import { sourceNotFound, type FileSourceKind, type FileSourcePage, type FileSourceRegistry } from './file-sources.js';
import { clientSideOf } from './kinds/accountant.js';
import { checkNotBlocked } from './kinds/accountant-rules.js';
import type { ThreadAccess } from './kinds/policy.js';
import type { ConversationThreadRecord, SupportMessageFileRecord } from './records.js';
import { inquiryClosed, type ThreadDeps } from './threads.js';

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
  /** MUT-1999: where "a document already in MTB3A" comes from (a seam: more providers plug in here). */
  sources: FileSourceRegistry;
  /** MUT-1999: copies from a source per person, like the receipt upload's start. */
  sourceLimiter: RateLimiter;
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
  if (thread.closedAt) throw inquiryClosed();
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

/** MUT-1999: a person's copies from a source per minute (as the receipts library's upload starts). */
export const THREAD_FILE_SOURCE_PER_MINUTE = 20;
export const FILE_SOURCE_PAGE_DEFAULT = 20;

/** A name that fits the column and can't name a path, from whatever the source stored. */
function safeFilename(name: string): string {
  const cleaned = Array.from(name.replace(/[\\/]/g, '_'))
    .filter((ch) => ch.charCodeAt(0) >= 0x20)
    .join('')
    .trim()
    .slice(0, 200);
  return cleaned === '' ? 'document' : cleaned;
}

/**
 * MUT-1999: the stored files of the thread's profile the caller may pick (scan-clean only). Only someone who may write
 * here: an ended thread is 409 THREAD_ENDED, a block 403 THREAD_BLOCKED. The accountant side reached the thread through
 * an ACTIVE grant on a readable book (the policy), so what they list is what that grant reads; never another profile's.
 */
export async function listThreadFileSources(
  deps: ThreadFileDeps,
  thread: ConversationThreadRecord,
  access: ThreadAccess,
  input: { userId: string; kind?: FileSourceKind | undefined; cursor?: string | undefined; limit: number },
): Promise<FileSourcePage> {
  await assertMayWrite(deps, thread, access, input.userId);
  return deps.sources.list({ organizationId: thread.organizationId, scanning: deps.scanning }, { kind: input.kind, cursor: input.cursor, limit: input.limit });
}

/**
 * MUT-1999: a READY, already-scanned thread file made from a stored file: the object is copied inside the bucket to the
 * thread file's key (never through this process) and the scan verdict is carried, so it is sent as `fileId` like an upload.
 */
export async function attachFromSource(
  deps: ThreadFileDeps,
  thread: ConversationThreadRecord,
  access: ThreadAccess,
  input: { userId: string; sourceId: string; now: Date; requestId: string | null; retryAfter: (seconds: number) => void },
): Promise<SupportMessageFileRecord> {
  const storage = requireStorage(deps);
  await assertMayWrite(deps, thread, access, input.userId);
  const decision = await deps.sourceLimiter.check(`thread-file-source:${input.userId}`, input.now);
  if (!decision.allowed) {
    input.retryAfter(decision.retryAfterSeconds);
    throw new ApiError('RATE_LIMITED', 'Too many files; try again later', { reason: 'THREAD_FILE_SOURCE_RATE', retryAfterSeconds: decision.retryAfterSeconds });
  }
  const source = await deps.sources.resolve({ organizationId: thread.organizationId, scanning: deps.scanning }, input.sourceId);
  if (!source) throw sourceNotFound();
  const stored = await storage.head(source.storageKey);
  // The scanned version only: an object replaced since its scan is not copied.
  if (!stored || (source.generation && stored.generation && source.generation !== stored.generation)) throw sourceNotFound();
  const id = randomUUID();
  const key = threadFileStorageKey(thread.organizationId, id);
  await storage.copy(source.storageKey, key);
  const copy = await storage.head(key);
  if (!copy) throw new ApiError('INTERNAL', 'The file could not be copied');
  try {
    const file = await deps.store.support.startThreadFile({
      id,
      threadId: thread.id,
      organizationId: thread.organizationId,
      uploadedByUserId: input.userId,
      filename: safeFilename(source.filename),
      mimeType: source.mimeType,
      sizeBytes: source.sizeBytes,
      storageKey: key,
      at: input.now,
      copied: { generation: copy.generation ?? null, scannedAt: source.scannedAt, scanEngine: source.scanEngine },
    });
    await deps.store.audit.append({ organizationId: thread.organizationId, actorType: 'USER', actorId: input.userId, action: 'thread.attachment_copied', entityType: 'support_thread', entityId: thread.id, metadata: { threadId: thread.id, fileId: file.id, source: input.sourceId.slice(0, input.sourceId.indexOf(':')), kind: source.kind }, requestId: input.requestId });
    return file;
  } catch (err) {
    await storage.remove(key).catch(() => undefined);
    throw err;
  }
}
