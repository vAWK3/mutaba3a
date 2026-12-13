import { createHash } from 'node:crypto';
import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, type PDFDocument } from 'pdf-lib';
import { appendRevision, catalogOf } from './incremental.js';
import type { RevocationValues } from './revocation.js';

/**
 * MUT-855 (design D3): the Document Security Store (ISO 32000-2 §12.8.4.3, ETSI EN 319 142-1 §5.4), added in an
 * incremental update after the signature: every certificate, OCSP response and CRL a validator needs, as Flate
 * streams, each once, and a /VRI entry per signature naming the ones that validate it. A later update (a document
 * time-stamp's, MUT-1865) adds to what is there.
 */
export interface DssEntry extends RevocationValues {
  /** The signature's /VRI key: vriKeyOf(its /Contents). */
  vriKey: string;
}

/**
 * The /VRI key of a signature: the upper-case hex SHA-1 of its /Contents. For a CAdES signature that is the whole
 * decoded string, zero padding included; for a document time-stamp the token alone (as iText and Acrobat compute it).
 */
export const vriKeyOf = (contents: Uint8Array): string => createHash('sha1').update(contents).digest('hex').toUpperCase();

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

type Kind = 'Certs' | 'OCSPs' | 'CRLs';
const VRI_KEY: Readonly<Record<Kind, string>> = { Certs: 'Cert', OCSPs: 'OCSP', CRLs: 'CRL' };

/** What the DSS already holds, by content hash, so a second update refers to it instead of adding it twice. */
function existing(doc: PDFDocument, dss: PDFDict | undefined, kind: Kind): Map<string, PDFRef> {
  const known = new Map<string, PDFRef>();
  for (const ref of dss?.lookupMaybe(PDFName.of(kind), PDFArray)?.asArray() ?? []) {
    if (!(ref instanceof PDFRef)) continue;
    const stream = doc.context.lookup(ref);
    if (stream instanceof PDFRawStream) known.set(sha(decodePDFRawStream(stream).decode()), ref);
  }
  return known;
}

/** The file with a revision that adds `entries` to its DSS (made if missing). The original bytes are its prefix. */
export function appendDss(pdf: Uint8Array, entries: readonly DssEntry[]): Promise<Uint8Array> {
  return appendRevision(pdf, ({ doc, add, update }) => {
    const { ref: catalogRef, dict: catalog } = catalogOf(doc);
    const old = catalog.lookupMaybe(PDFName.of('DSS'), PDFDict);
    const dss = doc.context.obj({}) as PDFDict;
    const vri = doc.context.obj({}) as PDFDict;
    for (const [key, value] of old?.lookupMaybe(PDFName.of('VRI'), PDFDict)?.entries() ?? []) vri.set(key, value);

    const stored: Record<Kind, Map<string, PDFRef>> = { Certs: existing(doc, old, 'Certs'), OCSPs: existing(doc, old, 'OCSPs'), CRLs: existing(doc, old, 'CRLs') };
    const refOf = (kind: Kind, bytes: Uint8Array) => {
      const hash = sha(bytes);
      let ref = stored[kind].get(hash);
      if (!ref) {
        ref = add(doc.context.flateStream(bytes));
        stored[kind].set(hash, ref);
      }
      return ref;
    };
    // PDFRef.of returns one instance per object, so a Set keeps each reference once.
    const refsOf = (kind: Kind, values: readonly Uint8Array[]) => [...new Set(values.map((bytes) => refOf(kind, bytes)))];

    for (const entry of entries) {
      const lists: Record<Kind, PDFRef[]> = { Certs: refsOf('Certs', entry.certificates), OCSPs: refsOf('OCSPs', entry.ocspResponses), CRLs: refsOf('CRLs', entry.crls) };
      const record = doc.context.obj({}) as PDFDict;
      for (const kind of Object.keys(lists) as Kind[]) if (lists[kind].length > 0) record.set(PDFName.of(VRI_KEY[kind]), doc.context.obj(lists[kind]));
      vri.set(PDFName.of(entry.vriKey), add(record));
    }
    for (const kind of Object.keys(stored) as Kind[]) if (stored[kind].size > 0) dss.set(PDFName.of(kind), doc.context.obj([...stored[kind].values()]));
    if (vri.entries().length > 0) dss.set(PDFName.of('VRI'), add(vri));
    catalog.set(PDFName.of('DSS'), add(dss));
    // ISO 32000-2's DSS in a PDF 1.7 file: the ESIC extension, level 5 (what Acrobat writes).
    if (!catalog.has(PDFName.of('Extensions'))) catalog.set(PDFName.of('Extensions'), doc.context.obj({ ESIC: { BaseVersion: PDFName.of('1.7'), ExtensionLevel: 5 } }));
    update(catalogRef, catalog);
  });
}
