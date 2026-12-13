import { createHash } from 'node:crypto';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, type PDFRawStream, type PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { printPdf } from '../../../../pdf/print.js';
import { appendDss, vriKeyOf } from '../dss.js';
import { appendRevision, catalogOf } from '../incremental.js';
import { revisionsOf } from '../revisions.js';

/** MUT-855 (design D2, D3): the incremental-update writer and the DSS it carries. */

const plain = async () => {
  const doc = await PDFDocument.load(await printPdf({ content: [{ text: 'MTB3A incremental test' }], defaultStyle: { font: 'PlexLatin' } }));
  return doc.save({ useObjectStreams: false });
};
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('appendRevision (MUT-855)', () => {
  it('keeps the original bytes as a prefix and writes a classic xref section that resolves', async () => {
    const original = await plain();
    const out = await appendRevision(original, ({ doc, add, update }) => {
      const { ref, dict } = catalogOf(doc);
      dict.set(PDFName.of('MTB3AMark'), add(doc.context.obj({ Hello: 'World' })));
      update(ref, dict);
    });
    expect(Buffer.from(out.subarray(0, original.length)).equals(Buffer.from(original))).toBe(true);
    const tail = text(out);
    const startxref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)![1]);
    expect(tail.slice(startxref, startxref + 4)).toBe('xref');
    // Every entry points at its own "N G obj" header.
    for (const [, first, count, body] of tail.slice(startxref).matchAll(/(\d+) (\d+)\n((?:\d{10} \d{5} n\r\n)+)/g)) {
      body!.split('\r\n').filter(Boolean).forEach((entry, i) => {
        const offset = Number(entry.slice(0, 10));
        expect(tail.slice(offset).startsWith(`${Number(first) + i} 0 obj`), `object ${Number(first) + i}`).toBe(true);
      });
      expect(body!.split('\r\n').filter(Boolean)).toHaveLength(Number(count));
    }
    const prev = Number(/\/Prev (\d+)/.exec(tail.slice(startxref))![1]);
    expect(prev).toBe(Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text(original))![1]));
    const reread = await PDFDocument.load(out);
    const mark = reread.catalog.lookup(PDFName.of('MTB3AMark'), PDFDict);
    expect(mark.get(PDFName.of('Hello'))?.toString()).toBe('/World');
    expect(reread.getPageCount()).toBe(1);
  });

  it('two revisions chain their /Prev and both read back', async () => {
    const original = await plain();
    const once = await appendRevision(original, ({ doc, add, update }) => {
      const { ref, dict } = catalogOf(doc);
      dict.set(PDFName.of('First'), add(doc.context.obj({ n: 1 })));
      update(ref, dict);
    });
    const twice = await appendRevision(once, ({ doc, add, update }) => {
      const { ref, dict } = catalogOf(doc);
      dict.set(PDFName.of('Second'), add(doc.context.obj({ n: 2 })));
      update(ref, dict);
    });
    expect(Buffer.from(twice.subarray(0, once.length)).equals(Buffer.from(once))).toBe(true);
    const revisions = revisionsOf(twice);
    expect(revisions).toHaveLength(3);
    expect(revisions[0]!.eofAt).toBe(revisionsOf(original)[0]!.eofAt);
    expect(revisions.slice(1).map((r) => r.end)).toEqual([once.length, twice.length]);
    expect(revisions[2]!.size).toBeGreaterThan(revisions[1]!.size);
    const reread = await PDFDocument.load(twice);
    expect(reread.catalog.has(PDFName.of('First'))).toBe(true);
    expect(reread.catalog.has(PDFName.of('Second'))).toBe(true);
  });

  it('refuses a file that does not end with %%EOF (bytes after the last revision)', async () => {
    const junk = new Uint8Array([...(await plain()), ...Buffer.from('\n% appended\n')]);
    await expect(appendRevision(junk, () => undefined)).rejects.toThrow('%%EOF');
  });
});

describe('appendDss (MUT-855)', () => {
  const certA = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01]);
  const certB = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x02]);
  const ocsp = new Uint8Array([0x30, 0x03, 0x0a, 0x01, 0x00]);

  async function dssOf(pdf: Uint8Array) {
    const doc = await PDFDocument.load(pdf);
    const dss = doc.catalog.lookup(PDFName.of('DSS'), PDFDict);
    const streams = (key: string) =>
      (dss.lookupMaybe(PDFName.of(key), PDFArray)?.asArray() ?? []).map((ref) => Buffer.from(decodePDFRawStream(doc.context.lookup(ref as PDFRef) as PDFRawStream).decode()).toString('hex'));
    const vri = dss.lookup(PDFName.of('VRI'), PDFDict);
    return { doc, dss, certs: streams('Certs'), ocsps: streams('OCSPs'), crls: streams('CRLs'), vri };
  }

  it('the VRI key is the upper-case hex SHA-1 of the /Contents bytes', () => {
    const contents = new Uint8Array([1, 2, 3, 0, 0]);
    expect(vriKeyOf(contents)).toBe(createHash('sha1').update(contents).digest('hex').toUpperCase());
  });

  it('adds each certificate once, Flate-compressed, with a VRI entry naming what validates the signature', async () => {
    const out = await appendDss(await plain(), [{ vriKey: 'AB12', certificates: [certA, certB, certA], ocspResponses: [ocsp], crls: [] }]);
    const { doc, certs, ocsps, crls, vri } = await dssOf(out);
    expect(certs).toEqual([Buffer.from(certA).toString('hex'), Buffer.from(certB).toString('hex')]);
    expect(ocsps).toEqual([Buffer.from(ocsp).toString('hex')]);
    expect(crls).toEqual([]);
    const entry = vri.lookup(PDFName.of('AB12'), PDFDict);
    expect(entry.lookup(PDFName.of('Cert'), PDFArray).size()).toBe(2);
    expect(entry.lookup(PDFName.of('OCSP'), PDFArray).size()).toBe(1);
    expect(entry.has(PDFName.of('CRL'))).toBe(false);
    const stream = doc.context.lookup(entry.lookup(PDFName.of('Cert'), PDFArray).get(0) as PDFRef) as PDFRawStream;
    expect(stream.dict.get(PDFName.of('Filter'))?.toString()).toBe('/FlateDecode');
    expect(doc.catalog.lookup(PDFName.of('Extensions'), PDFDict).has(PDFName.of('ESIC'))).toBe(true);
  });

  it('a second DSS update keeps what is there, refers to it rather than adding it twice, and adds its own VRI entry', async () => {
    const once = await appendDss(await plain(), [{ vriKey: 'AA', certificates: [certA], ocspResponses: [ocsp], crls: [] }]);
    const twice = await appendDss(once, [{ vriKey: 'BB', certificates: [certA, certB], ocspResponses: [], crls: [ocsp] }]);
    const { certs, ocsps, crls, vri } = await dssOf(twice);
    expect(certs).toHaveLength(2);
    expect(ocsps).toHaveLength(1);
    expect(crls).toHaveLength(1);
    expect(vri.has(PDFName.of('AA'))).toBe(true);
    expect(vri.has(PDFName.of('BB'))).toBe(true);
    const first = (await dssOf(once)).vri.lookup(PDFName.of('AA'), PDFDict).lookup(PDFName.of('Cert'), PDFArray).get(0)!.toString();
    expect(vri.lookup(PDFName.of('BB'), PDFDict).lookup(PDFName.of('Cert'), PDFArray).get(0)!.toString()).toBe(first);
  });
});
