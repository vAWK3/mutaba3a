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
  /**
   * MUT-2486: whether this is a well formed update of the revisions before it, so that a reader sees in it what the
   * verifier sees. It matters only for a revision added after a signature; an original's own history may not be.
   */
  sound: boolean;
  /**
   * Holds something this parser does not read: a cross-reference stream, /XRefStm or /Encrypt. No update after it can
   * be compared with what was there, so none is allowed once a signature has passed it.
   */
  opaque: boolean;
}

const EOF = /%%EOF(\r\n|\r|\n)?/g;

interface Xref {
  objects: Map<number, number>;
  size: number;
  root: number | null;
  trailer: string;
  /** Every entry leads to the object it names, none is freed, and each subsection holds the entries it counts. */
  entriesSound: boolean;
}

/** Whether the object at `offset` is the one the cross-reference entry says: a reader that finds another rebuilds the file. */
function defines(text: string, offset: number, number: number, generation: number): boolean {
  // PDF's own white space: a reader does not take the wider set `\s` matches, and one stray byte loses it the object.
  const head = /^[\0\t\n\f\r ]*(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj(?=[\0\t\n\f\r <[(/%])/.exec(text.slice(offset, offset + 64));
  return head !== null && Number(head[1]) === number && Number(head[2]) === generation;
}

function parseXref(text: string, at: number): Xref | null {
  if (text.slice(at, at + 4) !== 'xref') return null;
  const objects = new Map<number, number>();
  const trailerAt = text.indexOf('trailer', at);
  if (trailerAt < 0) return null;
  const lines = text.slice(at + 4, trailerAt).split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  let number = 0;
  let left = 0;
  let entriesSound = true;
  for (const line of lines) {
    const head = /^(\d+)\s+(\d+)$/.exec(line);
    if (head) {
      if (left !== 0) entriesSound = false;
      number = Number(head[1]);
      left = Number(head[2]);
      continue;
    }
    const entry = /^(\d{10})\s+(\d{5})\s+([nf])$/.exec(line);
    if (!entry) return null;
    if (entry[3] === 'n') {
      if (objects.has(number) || !defines(text, Number(entry[1]), number, Number(entry[2]))) entriesSound = false;
      objects.set(number, Number(entry[1]));
    } else if (number !== 0) entriesSound = false;
    number += 1;
    left -= 1;
  }
  if (left !== 0) entriesSound = false;
  const trailer = text.slice(trailerAt, trailerAt + 4096);
  const size = /\/Size\s+(\d+)/.exec(trailer);
  const root = /\/Root\s+(\d+)\s+\d+\s+R/.exec(trailer);
  return { objects, size: size ? Number(size[1]) : 0, root: root ? Number(root[1]) : null, trailer, entriesSound };
}

/** Keys whose objects or bytes this parser does not read. */
const OPAQUE = /\/(XRefStm|Encrypt)(?![A-Za-z0-9])/;

/**
 * The trailer of an update agrees with the one before it: the same catalog, no fewer objects, the previous
 * cross-reference as /Prev, each once (of a repeated key a reader may take either).
 */
function trailerSound(trailer: string, previous: { xrefAt: number; size: number; root: number | null }): boolean {
  const dictionary = trailer.slice(0, trailer.indexOf('startxref'));
  const only = (key: string, value: RegExp) => {
    const found = [...dictionary.matchAll(new RegExp(`/${key}(?![A-Za-z0-9])`, 'g'))];
    return found.length === 1 ? (value.exec(dictionary.slice(found[0]!.index))?.[1] ?? null) : null;
  };
  const size = only('Size', /^\/Size\s+(\d+)/);
  const root = only('Root', /^\/Root\s+(\d+)\s+\d+\s+R/);
  const prev = only('Prev', /^\/Prev\s+(\d+)/);
  return size !== null && Number(size) >= previous.size && root !== null && Number(root) === previous.root && prev !== null && Number(prev) === previous.xrefAt;
}

/** The file's revisions, first to last. Bytes after the last %%EOF are not a revision (the caller sees end < length). */
export function revisionsOf(pdf: Uint8Array): Revision[] {
  const text = Buffer.from(pdf).toString('latin1');
  const out: Revision[] = [];
  let start = 0;
  let previous = { xrefAt: -1, size: 0, root: null as number | null };
  for (const m of text.matchAll(EOF)) {
    const end = m.index + m[0].length;
    const section = text.slice(start, m.index);
    const startxref = [...section.matchAll(/startxref\s+(\d+)\s*$/g)].at(-1);
    const xref = startxref ? parseXref(text, Number(startxref[1])) : null;
    const xrefAt = startxref ? Number(startxref[1]) : -1;
    const opaque = xref === null || OPAQUE.test(xref.trailer.slice(0, xref.trailer.indexOf('startxref')));
    const sound = !opaque && xrefAt >= start && xref!.entriesSound && trailerSound(xref!.trailer, previous);
    out.push({ eofAt: m.index + 5, end, objects: xref?.objects ?? new Map(), size: xref?.size ?? 0, root: xref?.root ?? null, sound, opaque });
    previous = { xrefAt, size: xref?.size ?? previous.size, root: xref?.root ?? previous.root };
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
