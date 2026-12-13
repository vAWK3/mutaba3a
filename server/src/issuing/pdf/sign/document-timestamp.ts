import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, type PDFRef } from 'pdf-lib';
import { sha256 } from './cms.js';
import { appendRevision, catalogOf } from './incremental.js';
import { SigningSetupError } from './retry.js';
import type { Timestamper } from './timestamp.js';

/**
 * MUT-1865 (PAdES B-LTA, design D10): a document time-stamp (ISO 32000-2 §12.8.5) in its own incremental update after
 * the DSS: an invisible signature field whose /Contents is an RFC 3161 TimeStampToken over the SHA-256 of every byte
 * of the file but itself, from the same Timestamper as the signature's own time-stamp (and so verified the same way).
 * Its time proves the signature, its time-stamp and the DSS existed then, so the file still validates once those
 * certificates end, for as long as the document time-stamp authority's certificate lasts.
 */

/** Room for a TimeStampToken with the authority's chain (a Sectigo-class token is 5-7 KB). */
export const DOCUMENT_TIMESTAMP_BYTES = 16 * 1024;
const BYTE_RANGE_PATTERN = /\/ByteRange\s*\[\s*0\s+\/\*{10}\s+\/\*{10}\s+\/\*{10}\s*\]/g;
const FIELD_NAME = 'MTB3A archive time-stamp';

/** The file with a document time-stamp revision. Throws (never a half-filled file) when the authority fails. */
export async function addDocumentTimestamp(pdf: Uint8Array, timestamper: Timestamper): Promise<Uint8Array> {
  const prepared = await appendRevision(pdf, ({ doc, add, update }) => {
    const context = doc.context;
    const byteRange = PDFArray.withContext(context);
    byteRange.push(PDFNumber.of(0));
    for (let i = 0; i < 3; i += 1) byteRange.push(PDFName.of('**********'));
    const signature = add(
      context.obj({ Type: 'DocTimeStamp', Filter: 'Adobe.PPKLite', SubFilter: 'ETSI.RFC3161', ByteRange: byteRange, Contents: PDFHexString.of('0'.repeat(DOCUMENT_TIMESTAMP_BYTES * 2)) }),
    );
    const page = doc.getPage(0);
    const widget: PDFRef = add(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [0, 0, 0, 0], V: signature, T: PDFHexString.fromText(FIELD_NAME), F: 132, P: page.ref }));
    const annots = PDFArray.withContext(context);
    for (const item of page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.asArray() ?? []) annots.push(item);
    annots.push(widget);
    page.node.set(PDFName.of('Annots'), annots);
    update(page.ref, page.node);

    const { ref, dict: catalog } = catalogOf(doc);
    const oldForm = catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
    const form = context.obj({}) as PDFDict;
    for (const [key, value] of oldForm?.entries() ?? []) form.set(key, value);
    const fields = PDFArray.withContext(context);
    for (const item of oldForm?.lookupMaybe(PDFName.of('Fields'), PDFArray)?.asArray() ?? []) fields.push(item);
    fields.push(widget);
    form.set(PDFName.of('Fields'), fields);
    if (!form.has(PDFName.of('SigFlags'))) form.set(PDFName.of('SigFlags'), PDFNumber.of(3));
    catalog.set(PDFName.of('AcroForm'), form);
    update(ref, catalog);
  });

  const text = Buffer.from(prepared).toString('latin1');
  const from = pdf.length;
  const ranges = [...text.slice(from).matchAll(BYTE_RANGE_PATTERN)];
  if (ranges.length !== 1) throw new Error(`Expected one document time-stamp /ByteRange placeholder, found ${ranges.length}`);
  const rangeAt = from + ranges[0]!.index;
  const placeholder = `<${'0'.repeat(DOCUMENT_TIMESTAMP_BYTES * 2)}>`;
  const contentsStart = text.indexOf(placeholder, from);
  if (contentsStart < 0 || text.indexOf(placeholder, contentsStart + 1) >= 0) throw new Error('Expected one document time-stamp /Contents placeholder');
  const contentsEnd = contentsStart + placeholder.length;
  const filled = `/ByteRange [0 ${contentsStart} ${contentsEnd} ${prepared.length - contentsEnd}]`;
  if (filled.length > ranges[0]![0].length) throw new Error('The /ByteRange does not fit its placeholder');
  const out = Buffer.from(prepared);
  out.write(filled.padEnd(ranges[0]![0].length, ' '), rangeAt, 'latin1');
  const covered = Buffer.concat([out.subarray(0, contentsStart), out.subarray(contentsEnd)]);
  const token = await timestamper.timestamp(sha256(new Uint8Array(covered)));
  if (token.length > DOCUMENT_TIMESTAMP_BYTES) throw new SigningSetupError(`The document time-stamp (${token.length} bytes) does not fit its ${DOCUMENT_TIMESTAMP_BYTES}-byte placeholder`, 'SIGNATURE_TOO_LARGE');
  out.write(Buffer.from(token).toString('hex').toUpperCase().padEnd(DOCUMENT_TIMESTAMP_BYTES * 2, '0'), contentsStart + 1, 'latin1');
  return new Uint8Array(out);
}
