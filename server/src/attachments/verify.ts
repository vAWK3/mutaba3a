import { validationError } from '../agreements/compose.js';
import { matchesDeclaredType, SNIFF_BYTES } from './magic-bytes.js';
import type { AttachmentStorage } from './storage.js';

/**
 * Before a signed-URL upload turns READY (M6 brief §4): the object must exist and match what was declared.
 * 422 UPLOAD_INCOMPLETE when nothing was uploaded yet; 422 UPLOAD_MISMATCH when its size or type differ.
 * Shared by attachments, an expense's receipts (MUT-42) and the receipts library (MUT-255). MUT-56: returns the object's
 * generation, which `complete` stores so the scan and every download are pinned to the bytes that were checked.
 */
export async function verifyUploadedObject(storage: AttachmentStorage, declared: { storageKey: string; sizeBytes: number; mimeType: string }): Promise<{ generation: string | null }> {
  const object = await storage.head(declared.storageKey);
  if (!object) throw validationError('UPLOAD_INCOMPLETE', 'No object has been uploaded for this receipt yet');
  if (object.sizeBytes !== declared.sizeBytes || (object.contentType && object.contentType !== declared.mimeType)) {
    throw validationError('UPLOAD_MISMATCH', 'The uploaded object does not match the declared size or type', { declared: { sizeBytes: declared.sizeBytes, mimeType: declared.mimeType }, uploaded: { sizeBytes: object.sizeBytes, contentType: object.contentType } });
  }
  // MUT-2239: the declared type is the uploader's word; the first bytes are the file's. A mismatch is quarantined, never READY.
  const head = (await storage.readHead(declared.storageKey, object.generation ?? null, SNIFF_BYTES)) ?? new Uint8Array();
  if (!matchesDeclaredType(head, declared.mimeType)) {
    await storage.quarantine(declared.storageKey, object.generation ?? null).catch(() => storage.remove(declared.storageKey));
    throw validationError('UPLOAD_MISMATCH', 'The uploaded object does not match the declared size or type', { declared: { sizeBytes: declared.sizeBytes, mimeType: declared.mimeType } });
  }
  return { generation: object.generation ?? null };
}
