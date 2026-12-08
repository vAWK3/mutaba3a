/**
 * MUT-1321: how the Tax Authority wants a unified-structure file sent (guide "שידור קובץ במבנה אחיד", §3.2). Pure: no
 * network, so the boundaries are testable. Sizes are MiB, as the guide's byte counts show (33,554,432 = 32 MiB).
 */

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

/** One byte range of the file, both ends inclusive (an HTTP Content-Range). */
export interface ByteChunk {
  start: number;
  end: number;
}

/** The chunk size for a file, or null when it goes in one request (up to 32 MiB). */
export function chunkBytesFor(size: number): number | null {
  if (size <= 32 * MiB) return null;
  if (size <= 250 * MiB) return 32 * MiB;
  if (size <= GiB) return 64 * MiB;
  return 128 * MiB;
}

export function chunkPlan(size: number): ByteChunk[] {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError('A file to send has at least one byte');
  const chunk = chunkBytesFor(size) ?? size;
  const plan: ByteChunk[] = [];
  for (let start = 0; start < size; start += chunk) plan.push({ start, end: Math.min(start + chunk, size) - 1 });
  return plan;
}

/** `x-goog-content-length-range` ("0,1048576"): the largest file the signed link accepts, or null when it says nothing usable. */
export function maxBytesOf(headers: Record<string, string>): number | null {
  const value = headers['x-goog-content-length-range'];
  const match = typeof value === 'string' ? /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(value) : null;
  return match ? Number(match[2]) : null;
}
