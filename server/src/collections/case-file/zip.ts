import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';

/**
 * MUT-2333 (epic MUT-2321): the case file's ZIP, streamed and never stored. PDFs made for this download are held in
 * memory one list at a time (their total checked before the first byte); evidence is read from the bucket a chunk at
 * a time. An evidence object that is gone is left out and counted (`onMissing`); a failure after its first bytes
 * errors the stream, so the client never gets a ZIP that looks whole and isn't.
 */
export interface CaseFileEntry {
  name: string;
  /** A file made for this download (the summary, the statement, a document's signed copy). */
  bytes?: Uint8Array;
  /** An evidence file in the bucket; null when the object is gone. */
  open?: () => Promise<ReadableStream<Uint8Array> | null>;
  /** PDFs and photos are compressed already: STORE. */
  deflate: boolean;
  mtime: Date;
}

export async function* caseFileZip(entries: readonly CaseFileEntry[], onMissing: (count: number) => void): AsyncGenerator<Uint8Array, void, undefined> {
  const queue: Uint8Array[] = [];
  let failure: unknown = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else queue.push(chunk);
  });
  const drain = function* () {
    if (failure) throw failure;
    while (queue.length > 0) yield queue.shift()!;
  };
  let missing = 0;
  for (const entry of entries) {
    if (entry.bytes) {
      const file = entry.deflate ? new ZipDeflate(entry.name, { level: 6 }) : new ZipPassThrough(entry.name);
      file.mtime = entry.mtime;
      zip.add(file);
      file.push(entry.bytes, true);
      yield* drain();
      continue;
    }
    const stream = entry.open ? await entry.open().catch(() => null) : null;
    if (!stream) {
      missing += 1;
      continue;
    }
    const file = new ZipPassThrough(entry.name);
    file.mtime = entry.mtime;
    zip.add(file);
    const reader = stream.getReader();
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      file.push(next.value, false);
      yield* drain();
    }
    file.push(new Uint8Array(), true);
    yield* drain();
  }
  zip.end();
  yield* drain();
  if (missing > 0) onMissing(missing);
}

/** An ASCII name inside the ZIP (never what a person typed): `<prefix>/<nn>-<label>.<ext>`, the extension from the file. */
export function safeEntryName(prefix: string, index: number, label: string, filename: string): string {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(filename)?.[1]?.toLowerCase() ?? 'bin';
  return `${prefix}/${String(index + 1).padStart(2, '0')}-${label}.${ext}`;
}
