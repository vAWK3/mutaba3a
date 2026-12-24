import JSZip from 'jszip';
import { decodeTagged, HOSTED_EXPORT_ORIGIN } from '../../../../../server/src/records-file/codec.js';
import type { LocalSnapshotMaps } from '../../../../../server/src/repositories/memory.js';

/**
 * A downloaded zip read back for the tests with the server codec's own decode: the records as maps, whether the file
 * names an account's export, and each visible receipt's bytes (`missing`: its receipt has no file in the zip, or one of
 * another size).
 */
export async function decodeArchive(blob: Blob) {
  const zip = await JSZip.loadAsync(await readBytes(blob));
  const file = JSON.parse(await zip.file('records.json')!.async('string')) as { formatVersion: number; savedAt: string; origin?: string; maps: unknown };
  const maps = decodeTagged(file.maps) as LocalSnapshotMaps;
  const files: Array<{ key: string; type: string; bytes: ArrayBuffer }> = [];
  const missing: string[] = [];
  for (const receipt of maps.expReceipts.values()) {
    if (receipt.status !== 'READY' || receipt.deletedAt) continue;
    const bytes = await zip.file(`receipts/${receipt.storageKey}`)?.async('arraybuffer');
    if (bytes?.byteLength === receipt.sizeBytes) files.push({ key: receipt.storageKey, type: receipt.mimeType, bytes });
    else missing.push(receipt.storageKey);
  }
  return { snapshot: { formatVersion: file.formatVersion, savedAt: new Date(file.savedAt), maps }, fromAccount: file.origin === HOSTED_EXPORT_ORIGIN, files, missing };
}

/** `Blob.arrayBuffer` where the engine has it; `FileReader` in jsdom. */
export function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read the file'));
    reader.readAsArrayBuffer(blob);
  });
}
