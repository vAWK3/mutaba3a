import type { AttachmentStorage, SignedUrl, StoredObject } from '../../../server/src/attachments/storage.js';
import type { LocalSnapshotMaps } from '../../../server/src/repositories/memory.js';
import { localBlobUrl } from '../session/localBackendContract.js';
import { readBytes, type IndexedDbBlobStore } from './blobStore.js';

/**
 * The server's `AttachmentStorage`, on this device (MUT-287, brief §6). The
 * receipt routes run unchanged: they sign `local-blob:<key>` URLs (the
 * portal's local branches put and read the bytes), `head` the stored Blob for
 * the size/type check on complete, and `remove` on delete.
 *
 * `remove` only stages the key. The transport deletes staged files after the
 * request's snapshot has saved (`flushRemovals`) and forgets them otherwise
 * (`discardRemovals`), so a save that fails never leaves a receipt whose file
 * is already gone. Requests run one at a time under the lock, so one staging
 * set is enough.
 */
export class LocalAttachmentStorage implements AttachmentStorage {
  private readonly staged = new Set<string>();

  constructor(private readonly blobs: IndexedDbBlobStore) {}

  async signUpload(key: string, input: { mimeType: string; sizeBytes: number; ttlSeconds: number; now: Date }): Promise<SignedUrl & { headers: Record<string, string> }> {
    return { url: localBlobUrl(key), expiresAt: expiry(input), headers: { 'Content-Type': input.mimeType } };
  }

  async signDownload(key: string, input: { filename: string; mimeType: string; ttlSeconds: number; now: Date }): Promise<SignedUrl> {
    return { url: localBlobUrl(key), expiresAt: expiry(input) };
  }

  /** From the stored `{ type, size }` alone: the bytes are never loaded to answer it (review D11). */
  async head(key: string): Promise<StoredObject | null> {
    const stat = await this.blobs.stat(key);
    return stat ? { sizeBytes: stat.size, contentType: stat.type || null } : null;
  }

  /** MUT-2239: the first bytes, for the same type check on complete as the server's. */
  async readHead(key: string, _generation: string | null, length: number): Promise<Uint8Array | null> {
    const file = await this.blobs.getFile(key);
    return file ? new Uint8Array(file.bytes).subarray(0, length) : null;
  }

  async remove(key: string): Promise<void> {
    this.staged.add(key);
  }

  /** The interface's, for MUT-333's hard delete; local mode never registers it. Staged like `remove`. */
  async removePrefix(prefix: string): Promise<void> {
    for (const key of await this.blobs.keys()) if (key.startsWith(`${prefix}/`)) this.staged.add(key);
  }

  /** The interface's, for the documents zip's job (MUT-1640); local mode never registers it. */
  async writeStream(): Promise<void> {
    throw new Error('not on this device');
  }

  /** The interface's, for the hosted export (MUT-325); local mode never registers those routes. */
  async read(key: string): Promise<ReadableStream<Uint8Array> | null> {
    const file = await this.blobs.get(key);
    if (!file) return null;
    const bytes = new Uint8Array(await readBytes(file));
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }

  /** The interface's, for moving a receipt between profiles (MUT-503); local mode has no receipts library, so never. */
  async copy(): Promise<void> {
    throw new Error('Receipts are not moved between profiles on this device');
  }

  /** MUT-56: nothing is scanned on this device (the files never leave it), so nothing is quarantined. */
  async quarantine(): Promise<void> {
    throw new Error('Nothing is scanned on this device');
  }

  /** MUT-647: invoices issued elsewhere are attached signed in only (issuing is hosted). */
  async write(): Promise<void> {
    throw new Error('Invoices issued elsewhere are attached when signed in');
  }

  /** After the snapshot saved. A failed delete only leaves an orphan, which the next boot sweeps. */
  async flushRemovals(): Promise<void> {
    const keys = [...this.staged];
    this.staged.clear();
    await this.blobs.delete(keys).catch(() => undefined);
  }

  discardRemovals(): void {
    this.staged.clear();
  }
}

function expiry(input: { ttlSeconds: number; now: Date }): Date {
  return new Date(input.now.getTime() + input.ttlSeconds * 1000);
}

/** A `local-blob:` URL's lifetime, and how long a pending upload's file is kept for it (review D6). Same as the server's default. */
export const LOCAL_URL_TTL_SECONDS = 900;

interface StoredRecord {
  storageKey: unknown;
  status: string;
  deletedAt: Date | null;
  createdAt: Date;
}

function storedRecords(maps: LocalSnapshotMaps): StoredRecord[] {
  return [...maps.expReceipts.values(), ...maps.files.values()].filter((r) => !r.deletedAt && typeof r.storageKey === 'string' && r.storageKey !== '');
}

/**
 * Every file a live record still needs, for the sweeps: READY receipts and
 * documents (which share this storage through `attachmentRoutes`, though none
 * can be uploaded signed out today), and a pending upload's file while its
 * upload link is still valid, so another tab's upload in flight is never
 * swept, and an abandoned one is (review D6).
 */
export function liveStoredKeys(maps: LocalSnapshotMaps, now: Date): Set<string> {
  const pendingSince = now.getTime() - LOCAL_URL_TTL_SECONDS * 1000;
  const keys = new Set<string>();
  for (const record of storedRecords(maps)) {
    if (record.status !== 'READY' && record.createdAt.getTime() < pendingSince) continue;
    keys.add(record.storageKey as string);
  }
  return keys;
}

/**
 * The files a records file carries: READY receipts, the ones a person can
 * see, never a half-finished upload. Receipts only, because Restore reads
 * back receipts only; documents can't be uploaded signed out.
 */
export function backedUpKeys(maps: LocalSnapshotMaps): Set<string> {
  const keys = new Set<string>();
  for (const r of maps.expReceipts.values()) if (!r.deletedAt && r.status === 'READY' && typeof r.storageKey === 'string' && r.storageKey) keys.add(r.storageKey);
  return keys;
}

/** Deletes every stored file `live` doesn't name; returns how many. Run under the lock, over an up-to-date store. */
export async function sweepBlobs(blobs: IndexedDbBlobStore, live: ReadonlySet<string>): Promise<number> {
  const orphans = (await blobs.keys()).filter((key) => !live.has(key));
  await blobs.delete(orphans);
  return orphans.length;
}
