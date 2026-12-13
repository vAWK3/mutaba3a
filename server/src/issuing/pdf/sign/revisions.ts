import { decodePDFRawStream, PDFArray, PDFContext, PDFDict, PDFName, PDFObjectParser, PDFRawStream, PDFRef, type PDFObject } from 'pdf-lib';

/**
 * MUT-855: reads a signed PDF revision by revision, synchronously, for the verifier: where each revision ends, which
 * objects it defines, and those objects parsed. Only classic xref tables (what this signer writes); a file with
 * cross-reference streams reads as one revision with no objects, and the checks that need objects report it.
 */
export interface Revision {
  /** Offset just past this revision's %%EOF. */
  eofAt: number;
  /** Offset just past its end of line, if any (a signature may cover up to either). */
  end: number;
  /** Object number → offset of its definition in this revision. */
  objects: Map<number, number>;
  /** The trailer's /Size, /Root object number. */
  size: number;
  root: number | null;
}

const EOF = /%%EOF(\r\n|\r|\n)?/g;

function parseXref(text: string, at: number): { objects: Map<number, number>; size: number; root: number | null } | null {
  if (text.slice(at, at + 4) !== 'xref') return null;
  const objects = new Map<number, number>();
  const trailerAt = text.indexOf('trailer', at);
  if (trailerAt < 0) return null;
  const lines = text.slice(at + 4, trailerAt).split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  let number = 0;
  for (const line of lines) {
    const head = /^(\d+)\s+(\d+)$/.exec(line);
    if (head) {
      number = Number(head[1]);
      continue;
    }
    const entry = /^(\d{10})\s+(\d{5})\s+([nf])$/.exec(line);
    if (!entry) return null;
    if (entry[3] === 'n') objects.set(number, Number(entry[1]));
    number += 1;
  }
  const trailer = text.slice(trailerAt, trailerAt + 4096);
  const size = /\/Size\s+(\d+)/.exec(trailer);
  const root = /\/Root\s+(\d+)\s+\d+\s+R/.exec(trailer);
  return { objects, size: size ? Number(size[1]) : 0, root: root ? Number(root[1]) : null };
}

/** The file's revisions, first to last. Bytes after the last %%EOF are not a revision (the caller sees end < length). */
export function revisionsOf(pdf: Uint8Array): Revision[] {
  const text = Buffer.from(pdf).toString('latin1');
  const out: Revision[] = [];
  let start = 0;
  for (const m of text.matchAll(EOF)) {
    const end = m.index + m[0].length;
    const section = text.slice(start, m.index);
    const startxref = [...section.matchAll(/startxref\s+(\d+)\s*$/g)].at(-1);
    const xref = startxref ? parseXref(text, Number(startxref[1])) : null;
    out.push({ eofAt: m.index + 5, end, objects: xref?.objects ?? new Map(), size: xref?.size ?? 0, root: xref?.root ?? null });
    start = end;
  }
  return out;
}

/** The revision a signature covering bytes [0, coveredTo) ends with, or -1. */
export const revisionEndingAt = (revisions: readonly Revision[], coveredTo: number): number => revisions.findIndex((r) => r.eofAt <= coveredTo && coveredTo <= r.end);

/** Reads objects as of a given revision (the latest definition at or before it). */
export class ObjectReader {
  private readonly context = PDFContext.create();

  constructor(
    private readonly pdf: Uint8Array,
    private readonly revisions: readonly Revision[],
  ) {}

  /** Offset of object `number` as of revision `upTo` (inclusive), or null. */
  offsetOf(number: number, upTo = this.revisions.length - 1): number | null {
    for (let i = upTo; i >= 0; i -= 1) {
      const at = this.revisions[i]!.objects.get(number);
      if (at !== undefined) return at;
    }
    return null;
  }

  parseAt(offset: number): PDFObject | null {
    const head = /^\s*\d+\s+\d+\s+obj\s*/.exec(Buffer.from(this.pdf.subarray(offset, offset + 64)).toString('latin1'));
    if (!head) return null;
    try {
      return PDFObjectParser.forBytes(this.pdf.subarray(offset + head[0].length), this.context).parseObject();
    } catch {
      return null;
    }
  }

  object(number: number, upTo?: number): PDFObject | null {
    const at = this.offsetOf(number, upTo);
    return at === null ? null : this.parseAt(at);
  }

  resolve(value: PDFObject | undefined, upTo?: number): PDFObject | null {
    if (value instanceof PDFRef) return this.object(value.objectNumber, upTo);
    return value ?? null;
  }

  dict(value: PDFObject | undefined, upTo?: number): PDFDict | null {
    const resolved = this.resolve(value, upTo);
    return resolved instanceof PDFDict ? resolved : null;
  }

  /** A stream's decoded bytes. */
  streamBytes(value: PDFObject | undefined, upTo?: number): Uint8Array | null {
    const resolved = this.resolve(value, upTo);
    if (!(resolved instanceof PDFRawStream)) return null;
    try {
      return decodePDFRawStream(resolved).decode();
    } catch {
      return null;
    }
  }

  /** The catalog as of revision `upTo`. */
  catalog(upTo = this.revisions.length - 1): PDFDict | null {
    for (let i = upTo; i >= 0; i -= 1) {
      const root = this.revisions[i]!.root;
      if (root !== null) return this.dict(PDFRef.of(root), upTo);
    }
    return null;
  }

  /** The DSS's certificates, OCSP responses and CRLs (decoded), as of the last revision. */
  dss(): { certificates: Uint8Array[]; ocspResponses: Uint8Array[]; crls: Uint8Array[] } | null {
    const dss = this.dict(this.catalog()?.get(PDFName.of('DSS')));
    if (!dss) return null;
    const list = (key: string) =>
      (this.resolve(dss.get(PDFName.of(key))) instanceof PDFArray ? (this.resolve(dss.get(PDFName.of(key))) as PDFArray).asArray() : []).map((v) => this.streamBytes(v)).filter((b): b is Uint8Array => b !== null);
    return { certificates: list('Certs'), ocspResponses: list('OCSPs'), crls: list('CRLs') };
  }
}
