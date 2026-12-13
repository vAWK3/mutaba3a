import { PDFArray, PDFDocument, PDFRef, type PDFDict, type PDFObject } from 'pdf-lib';

/**
 * MUT-855 (design D2): an incremental update (ISO 32000-1 §7.5.6): new and changed objects appended after the file's
 * last %%EOF, with their own cross-reference section and a trailer whose /Prev points at the previous one. The bytes
 * before are never touched, so a signature over them stays valid; that is how a DSS or a document time-stamp joins a
 * signed PDF. pdf-lib reads the file but can't write an update, so this writes one. It needs a classic xref table
 * before it (what pdf-lib writes without object streams, as signPdf saves) and writes one itself.
 *
 * Nothing here knows about issued documents: signature requests (MUT-1847) can reuse it.
 */
export interface RevisionEdit {
  /** The file as it stands, parsed. Read from it; change it only through add() and update(). */
  readonly doc: PDFDocument;
  /** A new indirect object: its reference (the next free object number). */
  add(object: PDFObject): PDFRef;
  /** A new version of an existing object (the catalog, a page). */
  update(ref: PDFRef, object: PDFObject): void;
}

const EOF_AT_END = /%%EOF[\r\n]*$/;
const latin1 = (text: string) => Buffer.from(text, 'latin1');

function lastStartXref(text: string): number {
  const all = [...text.matchAll(/startxref\s+(\d+)\s+%%EOF/g)];
  const last = all.at(-1);
  if (!last) throw new Error('The PDF has no startxref');
  return Number(last[1]);
}

/** The previous trailer's /Size: the first object number past every one in use. */
function previousSize(text: string, xrefAt: number): number {
  const trailer = text.indexOf('trailer', xrefAt);
  const size = trailer >= 0 ? /\/Size\s+(\d+)/.exec(text.slice(trailer, trailer + 2048)) : null;
  if (!size) throw new Error('The PDF has no classic trailer with /Size where its startxref points (object streams are not supported)');
  return Number(size[1]);
}

function bytesOf(object: PDFObject): Uint8Array {
  const out = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(out, 0);
  return out;
}

const pad = (value: number, width: number) => String(value).padStart(width, '0');

/** The file with one more revision holding what `edit` added and updated. The original bytes are its prefix. */
export async function appendRevision(pdf: Uint8Array, edit: (revision: RevisionEdit) => void | Promise<void>): Promise<Uint8Array> {
  const text = Buffer.from(pdf).toString('latin1');
  if (!EOF_AT_END.test(text)) throw new Error('The PDF does not end with %%EOF');
  const prevXref = lastStartXref(text);
  if (text.slice(prevXref, prevXref + 4) !== 'xref') throw new Error('The PDF\'s last cross-reference is not a classic xref table');
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  let next = Math.max(previousSize(text, prevXref), doc.context.largestObjectNumber + 1);
  const written = new Map<number, { ref: PDFRef; object: PDFObject }>();
  await edit({
    doc,
    add(object) {
      const ref = PDFRef.of(next);
      next += 1;
      written.set(ref.objectNumber, { ref, object });
      return ref;
    },
    update(ref, object) {
      written.set(ref.objectNumber, { ref, object });
    },
  });
  if (written.size === 0) return pdf;

  const parts: Uint8Array[] = [pdf];
  let offset = pdf.length;
  const push = (bytes: Uint8Array) => {
    parts.push(bytes);
    offset += bytes.length;
  };
  if (!/[\r\n]$/.test(text)) push(latin1('\n'));
  const entries = [...written.values()].sort((a, b) => a.ref.objectNumber - b.ref.objectNumber);
  const offsets = new Map<number, number>();
  for (const { ref, object } of entries) {
    offsets.set(ref.objectNumber, offset);
    push(latin1(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    push(bytesOf(object));
    push(latin1('\nendobj\n'));
  }

  const xrefAt = offset;
  let xref = 'xref\n';
  for (let i = 0; i < entries.length; ) {
    let j = i;
    while (j + 1 < entries.length && entries[j + 1]!.ref.objectNumber === entries[j]!.ref.objectNumber + 1) j += 1;
    xref += `${entries[i]!.ref.objectNumber} ${j - i + 1}\n`;
    for (let k = i; k <= j; k += 1) xref += `${pad(offsets.get(entries[k]!.ref.objectNumber)!, 10)} ${pad(entries[k]!.ref.generationNumber, 5)} n\r\n`;
    i = j + 1;
  }
  const { Root, Info, ID } = doc.context.trailerInfo;
  if (!Root) throw new Error('The PDF has no catalog');
  const trailer = [`/Size ${next}`, `/Root ${Root.toString()}`, ...(Info ? [`/Info ${Info.toString()}`] : []), ...(ID ? [`/ID ${ID.toString()}`] : []), `/Prev ${prevXref}`].join('\n');
  push(latin1(`${xref}trailer\n<<\n${trailer}\n>>\nstartxref\n${xrefAt}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(parts));
}

/** The catalog's reference and its dictionary, as the file stands. */
export function catalogOf(doc: PDFDocument): { ref: PDFRef; dict: PDFDict } {
  const ref = doc.context.trailerInfo.Root;
  if (!(ref instanceof PDFRef)) throw new Error('The PDF\'s catalog is not an indirect object');
  return { ref, dict: doc.catalog };
}

/** Appends to an array entry of `dict` (made if missing; resolved if indirect, then written back direct). */
export function arrayIn(doc: PDFDocument, dict: PDFDict, key: Parameters<PDFDict['get']>[0]): PDFArray {
  const existing = dict.lookupMaybe(key, PDFArray);
  const array = PDFArray.withContext(doc.context);
  for (const item of existing?.asArray() ?? []) array.push(item);
  dict.set(key, array);
  return array;
}
