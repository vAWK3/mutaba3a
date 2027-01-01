import { UPLOAD_ROOM } from '../../pdf/png.js';
import { printPdf } from '../../pdf/print.js';
import { readablePicture } from '../../pdf/readable-images.js';
import type { IssuedDocumentRecord } from '../../repositories/ports.js';
import { buildViewModel, INKS, type PdfRenderOptions } from './model.js';
import { layoutDocument, styleOf, type LookOptions } from './styles.js';

/**
 * MUT-640: an issued document as a PDF. The style and ink are the document's own (snapshotted at issue), never the
 * profile's current setting, so every later copy prints exactly like the original.
 */
/** MUT-646: a logo the engine can draw. Tried once, at upload, and read first, as the engine can't refuse a damaged one (MUT-2838). */
export async function logoPrints(bytes: Uint8Array): Promise<boolean> {
  try {
    await printPdf({ content: [{ image: readablePicture(bytes, { ...UPLOAD_ROOM }), fit: [16, 16] }] });
    return true;
  } catch {
    return false;
  }
}

/** MUT-1614: `look.lookV2` (DOCUMENT_LOOK_V2) prints direction B in the document's accent; off, the first look in its ink. */
export function renderIssuedDocumentPdf(doc: IssuedDocumentRecord, options: PdfRenderOptions, look: LookOptions = {}): Promise<Buffer> {
  const ink = look.lookV2 || doc.ink !== 'BLUE' ? INKS.BLACK : INKS.BLUE;
  return printPdf(layoutDocument(buildViewModel(doc, ink, options), styleOf(doc.style), look));
}
