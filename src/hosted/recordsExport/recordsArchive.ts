/**
 * "Download my records" with receipts (MUT-287, eng review R2 / D3): a zip of
 * `records.json` (the records file, recordsFile.ts) and one binary entry per
 * receipt file under `receipts/<storage key>`. Binary entries keep the file
 * free of base64 and of any text-size ceiling. jszip loads only here, on
 * Download, never with the app.
 */

const RECORDS_ENTRY = 'records.json';
const RECEIPTS_DIR = 'receipts/';
const ZIP_MIME = 'application/zip';

/** What goes in a records file: the records as text and each live file's bytes. */
export interface RecordsArchiveContents {
  recordsJson: string;
  files: Array<{ key: string; bytes: ArrayBuffer }>;
}

export async function zipRecordsArchive(contents: RecordsArchiveContents): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file(RECORDS_ENTRY, contents.recordsJson);
  // A view made here: jszip type-checks with instanceof, and a buffer can belong to another realm.
  // STORE: receipts are PDF/JPEG/PNG, already compressed, so DEFLATE would only cost time.
  for (const { key, bytes } of contents.files) zip.file(`${RECEIPTS_DIR}${key}`, new Uint8Array(bytes), { binary: true, compression: 'STORE' });
  return zip.generateAsync({ type: 'blob', mimeType: ZIP_MIME, compression: 'DEFLATE' });
}
