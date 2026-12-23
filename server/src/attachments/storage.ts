import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Storage } from '@google-cloud/storage';
import { matchesDeclaredType } from './magic-bytes.js';
import { contentDisposition, type DownloadDisposition } from './rules.js';

/**
 * Where attachment bytes live (M6 brief §4). The API never streams files: it
 * hands out short-lived signed URLs for upload and download and checks the
 * object after the upload. Two implementations: GCS (production, V4 signed
 * URLs through the service account's IAM signBlob — no key file) and memory
 * (tests, where "uploading" is a method call).
 */
export interface SignedUrl {
  url: string;
  expiresAt: Date;
}

/** MUT-260 (A12): what signDownload takes. `disposition` absent means attachment, as before. */
export interface SignDownloadInput {
  filename: string;
  mimeType: string;
  ttlSeconds: number;
  now: Date;
  disposition?: DownloadDisposition;
  /** MUT-56 (D5): the scanned version. A replaced object answers 404 on the pinned link. */
  generation?: string | null;
}

export interface StoredObject {
  sizeBytes: number;
  contentType: string | null;
  /** MUT-56: the object's version (GCS generation). A replaced object has a new one. */
  generation?: string | null;
}

export interface AttachmentStorage {
  signUpload(key: string, input: { mimeType: string; sizeBytes: number; ttlSeconds: number; now: Date }): Promise<SignedUrl & { headers: Record<string, string> }>;
  signDownload(key: string, input: SignDownloadInput): Promise<SignedUrl>;
  head(key: string): Promise<StoredObject | null>;
  remove(key: string): Promise<void>;
  /**
   * MUT-325: the object's bytes as a stream, null when it isn't there. The one place the API passes bytes on:
   * "Download my records" pipes each file into the person's records file (brief §3: the bucket has no CORS, so the
   * portal can't fetch a signed URL itself). Streamed, never buffered.
   */
  read(key: string, generation?: string | null): Promise<ReadableStream<Uint8Array> | null>;
  /** MUT-2239: the object's first `length` bytes (a ranged read), null when it isn't there. For the type check on `complete`. */
  readHead(key: string, generation: string | null, length: number): Promise<Uint8Array | null>;
  /**
   * MUT-56 (D6): moves an infected object out of the serving bucket into the quarantine bucket (copy with
   * `ifGenerationMatch: 0`, where 412 means it is already there, then delete the source), so even a signed URL issued
   * earlier answers 404. Safe to repeat.
   */
  quarantine(key: string, generation?: string | null): Promise<void>;
  /**
   * MUT-333 (R1): deletes every object under `<prefix>/` (a deleted profile's `org/<id>`, profileStoragePrefix). Safe
   * to repeat: nothing there is not an error.
   */
  removePrefix(prefix: string): Promise<void>;
  /**
   * MUT-503: copies an object to a new key inside the bucket, never through this process (GCS rewrites it in place).
   * Overwrites `to`; throws when `from` is not there.
   */
  copy(from: string, to: string): Promise<void>;
  /**
   * MUT-647: stores bytes the API itself received (an invoice issued elsewhere, sent by the portal: the bucket has no
   * CORS, so a browser can't PUT to a signed URL). At most the upload cap (10 MB), so buffered.
   */
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** MUT-1640: a file the API builds, too large to hold (a documents zip), chunk by chunk. A failed source leaves no object. */
  writeStream(key: string, chunks: AsyncIterable<Uint8Array>, contentType: string): Promise<void>;
}

export class GcsAttachmentStorage implements AttachmentStorage {
  private readonly storage: Storage;

  constructor(
    private readonly bucket: string,
    storage: Storage = new Storage(),
    /** MUT-56 (D6): where an infected object goes. Absent only where no scanner runs. */
    private readonly quarantineBucket: string | null = null,
  ) {
    this.storage = storage;
  }

  async signUpload(key: string, input: { mimeType: string; sizeBytes: number; ttlSeconds: number; now: Date }) {
    const expiresAt = new Date(input.now.getTime() + input.ttlSeconds * 1000);
    const [url] = await this.storage
      .bucket(this.bucket)
      .file(key)
      .getSignedUrl({ version: 'v4', action: 'write', expires: expiresAt, contentType: input.mimeType, extensionHeaders: { 'x-goog-content-length-range': `0,${input.sizeBytes}` } });
    return { url, expiresAt, headers: { 'Content-Type': input.mimeType, 'x-goog-content-length-range': `0,${input.sizeBytes}` } };
  }

  async signDownload(key: string, input: SignDownloadInput) {
    const expiresAt = new Date(input.now.getTime() + input.ttlSeconds * 1000);
    const [url] = await this.storage
      .bucket(this.bucket)
      .file(key)
      .getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: expiresAt,
        responseDisposition: contentDisposition(input.filename, input.disposition),
        responseType: input.mimeType,
        ...(input.generation ? { queryParams: { generation: input.generation } } : {}),
      });
    return { url, expiresAt };
  }

  async head(key: string): Promise<StoredObject | null> {
    const file = this.storage.bucket(this.bucket).file(key);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [metadata] = await file.getMetadata();
    return { sizeBytes: Number(metadata.size ?? 0), contentType: metadata.contentType ?? null, generation: metadata.generation === undefined ? null : String(metadata.generation) };
  }

  async remove(key: string): Promise<void> {
    await this.storage.bucket(this.bucket).file(key).delete({ ignoreNotFound: true });
  }

  async removePrefix(prefix: string): Promise<void> {
    await this.storage.bucket(this.bucket).deleteFiles({ prefix: `${prefix}/`, force: true });
  }

  async copy(from: string, to: string): Promise<void> {
    const bucket = this.storage.bucket(this.bucket);
    await bucket.file(from).copy(bucket.file(to));
  }

  async write(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.storage.bucket(this.bucket).file(key).save(Buffer.from(bytes), { contentType, resumable: false });
  }

  async writeStream(key: string, chunks: AsyncIterable<Uint8Array>, contentType: string): Promise<void> {
    await pipeline(Readable.from(chunks, { objectMode: false }), this.storage.bucket(this.bucket).file(key).createWriteStream({ contentType }));
  }

  async read(key: string, generation?: string | null): Promise<ReadableStream<Uint8Array> | null> {
    const file = this.storage.bucket(this.bucket).file(key, generation ? { generation } : undefined);
    const [exists] = await file.exists();
    if (!exists) return null;
    return Readable.toWeb(file.createReadStream()) as ReadableStream<Uint8Array>;
  }

  async readHead(key: string, generation: string | null, length: number): Promise<Uint8Array | null> {
    const file = this.storage.bucket(this.bucket).file(key, generation ? { generation } : undefined);
    const [exists] = await file.exists();
    if (!exists) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of file.createReadStream({ start: 0, end: length - 1 })) chunks.push(chunk as Buffer);
    return new Uint8Array(Buffer.concat(chunks)).subarray(0, length);
  }

  async quarantine(key: string, generation?: string | null): Promise<void> {
    if (!this.quarantineBucket) throw new Error('No quarantine bucket configured');
    const source = this.storage.bucket(this.bucket).file(key, generation ? { generation } : undefined);
    const [exists] = await source.exists();
    if (exists) {
      try {
        await source.copy(this.storage.bucket(this.quarantineBucket).file(`${key}.${generation ?? 'x'}`), { preconditionOpts: { ifGenerationMatch: 0 } });
      } catch (err) {
        if ((err as { code?: number }).code !== 412) throw err;
      }
    }
    await this.storage.bucket(this.bucket).file(key).delete({ ignoreNotFound: true });
  }
}

const TEST_HEADERS: Record<string, Uint8Array> = {
  'application/pdf': new TextEncoder().encode('%PDF-1.4\n'),
  'image/jpeg': Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]),
  'image/png': Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/heic': Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]),
};

/** Test double: objects appear when a test calls `put`; URLs are deterministic strings. */
export class MemoryAttachmentStorage implements AttachmentStorage {
  readonly objects = new Map<string, StoredObject>();
  readonly removed: string[] = [];
  /** MUT-325: the bytes behind an object, for the tests that read them back. An object put without bytes reads as empty. */
  readonly contents = new Map<string, Uint8Array>();

  /** MUT-56: objects moved out of the serving bucket by an infected scan. */
  readonly quarantined = new Map<string, { object: StoredObject; bytes: Uint8Array | undefined }>();
  private generations = 0;

  put(key: string, object: StoredObject, bytes?: Uint8Array): void {
    // A new object (or an overwrite) gets a new generation, as GCS does.
    this.objects.set(key, { ...object, generation: object.generation ?? String(++this.generations) });
    if (bytes) this.contents.set(key, bytes);
  }

  async write(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.put(key, { sizeBytes: bytes.byteLength, contentType }, bytes);
  }

  async writeStream(key: string, chunks: AsyncIterable<Uint8Array>, contentType: string): Promise<void> {
    const parts: Uint8Array[] = [];
    for await (const chunk of chunks) parts.push(chunk);
    await this.write(key, new Uint8Array(Buffer.concat(parts)), contentType);
  }

  async signUpload(key: string, input: { mimeType: string; sizeBytes: number; ttlSeconds: number; now: Date }) {
    const expiresAt = new Date(input.now.getTime() + input.ttlSeconds * 1000);
    return { url: `memory://upload/${key}?expires=${expiresAt.getTime()}`, expiresAt, headers: { 'Content-Type': input.mimeType, 'x-goog-content-length-range': `0,${input.sizeBytes}` } };
  }

  async signDownload(key: string, input: SignDownloadInput) {
    const expiresAt = new Date(input.now.getTime() + input.ttlSeconds * 1000);
    return { url: `memory://download/${key}?expires=${expiresAt.getTime()}&name=${encodeURIComponent(input.filename)}${input.disposition === 'inline' ? '&disposition=inline' : ''}${input.generation ? `&generation=${input.generation}` : ''}`, expiresAt };
  }

  async head(key: string): Promise<StoredObject | null> {
    return this.objects.get(key) ?? null;
  }

  async remove(key: string): Promise<void> {
    this.objects.delete(key);
    this.contents.delete(key);
    this.removed.push(key);
  }

  async removePrefix(prefix: string): Promise<void> {
    for (const key of [...this.objects.keys()]) if (key.startsWith(`${prefix}/`)) await this.remove(key);
  }

  async copy(from: string, to: string): Promise<void> {
    const object = this.objects.get(from);
    if (!object) throw new Error(`No object at ${from}`);
    this.objects.set(to, { ...object });
    const bytes = this.contents.get(from);
    if (bytes) this.contents.set(to, bytes.slice());
  }

  async quarantine(key: string, generation?: string | null): Promise<void> {
    const object = this.objects.get(key);
    if (object && (!generation || object.generation === generation)) this.quarantined.set(key, { object, bytes: this.contents.get(key) });
    this.objects.delete(key);
    this.contents.delete(key);
  }

  /**
   * MUT-2239: with `strictHeads` the real first bytes. Otherwise bytes that are not a header of the object's own type
   * (most tests put placeholder bytes) read as a well-formed one, so only the tests of the check itself see a mismatch.
   */
  strictHeads = false;

  async readHead(key: string, generation: string | null, length: number): Promise<Uint8Array | null> {
    const object = this.objects.get(key);
    if (!object || (generation && object.generation !== generation)) return null;
    const bytes = this.contents.get(key) ?? new Uint8Array();
    const type = object.contentType ?? '';
    if (!this.strictHeads && TEST_HEADERS[type] && !matchesDeclaredType(bytes, type)) return TEST_HEADERS[type]!.slice(0, length);
    return bytes.slice(0, length);
  }

  async read(key: string, generation?: string | null): Promise<ReadableStream<Uint8Array> | null> {
    const object = this.objects.get(key);
    if (!object || (generation && object.generation !== generation)) return null;
    const bytes = this.contents.get(key) ?? new Uint8Array();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }
}
