import type { AttachmentStorage } from '../../attachments/storage.js';

/**
 * MUT-1332 (ADR-462): where a receipt's thumbnail lives, its removal, and what can be rendered. Kept apart from the renderer (native
 * libraries, node: imports) because routes that the signed-out portal runs in the browser import it.
 */

/** Beside its original, in the same bucket. */
export function thumbnailKeyOf(storageKey: string): string {
  return `${storageKey}.thumb.webp`;
}

/** AC6: a receipt's file goes, so does its thumbnail. Best effort, as the original's removal. */
export async function removeThumbnail(storage: Pick<AttachmentStorage, 'remove'>, receipt: { thumbnailKey?: string | null }): Promise<void> {
  if (receipt.thumbnailKey) await storage.remove(receipt.thumbnailKey).catch(() => undefined);
}

/** The longest side of a thumbnail, in pixels. */
export const THUMBNAIL_MAX_SIDE = 480;
/** Originals above this are not rendered (TOO_LARGE). Uploads are capped at 10 MB today; this guards larger sources. */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

const RASTER = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** PDFs and the raster types sharp reads; anything else (HEIC…) is UNSUPPORTED and the card shows the original. */
export function isRenderable(mimeType: string): boolean {
  return mimeType === 'application/pdf' || RASTER.has(mimeType);
}
