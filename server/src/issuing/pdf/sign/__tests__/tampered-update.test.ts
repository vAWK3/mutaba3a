import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { printPdf } from '../../../../pdf/print.js';
import { buildSignedData, OID, sha256 } from '../cms.js';
import { appendRevision, catalogOf } from '../incremental.js';
import { devRevocationHttp } from '../index.js';
import { devSigningAuthority } from '../keys.js';
import { addArchiveTimestamp, signDocument } from '../pades.js';
import { revocationSource } from '../revocation.js';
import { revisionsOf } from '../revisions.js';
import { localTimestamper } from '../timestamp.js';
import { checkSignedPdf } from '../verify.js';

const testPdf = (text: string) => printPdf({ content: [{ text }], defaultStyle: { font: 'PlexLatin' } });

/** MUT-2486: the bytes after the last time-stamp are hashed by nothing, so the check must read them as a reader will. */

const sealedOnce = (async () =>
  signDocument(await testPdf('A sealed file'), { reason: 'r', name: 'n', signedAt: new Date() }, (await devSigningAuthority()).signer, localTimestamper(async () => (await devSigningAuthority()).timestampAuthority), {
    level: 'B-LTA',
    original: true,
    revocation: revocationSource({ http: devRevocationHttp(), pause: async () => undefined }),
  }))();

/** What a caller asks of a sealed file: intact, and still at the level it was sealed at. */
const passes = (pdf: Uint8Array) => {
  const check = checkSignedPdf(pdf);
  return check.intact && check.level === 'B-LTA';
};

async function sample() {
  const sealed = await sealedOnce;
  const text = Buffer.from(sealed).toString('latin1');
  const from = checkSignedPdf(sealed).signatures.at(-1)!.coveredTo;
  const root = revisionsOf(sealed).at(-1)!.root!;
  const replaced = (at: number, value: string) => {
    const out = new Uint8Array(sealed);
    out.set(Buffer.from(value, 'latin1'), at);
    return out;
  };
  return { sealed, text, from, root, replaced };
}

/** What each page paints, by a reader that follows the cross-reference and rebuilds the file when it can't. */
async function pagesOf(pdf: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), disableFontFace: true, verbosity: 0 }).promise.catch(() => null);
  if (!doc) return 'unreadable';
  try {
    const pages: unknown[] = [doc.numPages];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const list = await page.getOperatorList();
      pages.push(page.view, page.rotate, list.fnArray, (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')));
    }
    return JSON.stringify(pages);
  } catch {
    return 'unreadable';
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

describe('a change after the last time-stamp (MUT-2486)', () => {
  it('the untouched file passes, and ends in a revision nothing covers', async () => {
    const { sealed, from } = await sample();
    expect(passes(sealed)).toBe(true);
    expect(from).toBeLessThan(sealed.length);
  });

  it('an object header naming another number than its cross-reference entry is refused: a reader shows a blank page', async () => {
    const { text, from, root, replaced } = await sample();
    const at = text.indexOf(`\n${root} 0 obj`, from - 1) + 1;
    expect(at).toBeGreaterThanOrEqual(from);
    const check = checkSignedPdf(replaced(at, String((root + 2) % 10)));
    expect(check.intact).toBe(false);
    expect(check.problems).toContain('the signature does not cover the whole file');
  });

  it('MUT-2486: an object header naming another generation than its cross-reference entry is refused', async () => {
    const { text, from, root, replaced } = await sample();
    const at = text.indexOf(`\n${root} 0 obj`, from - 1) + 1;
    expect(at).toBeGreaterThanOrEqual(from);
    const check = checkSignedPdf(replaced(at + String(root).length + 1, '1'));
    expect(check.intact).toBe(false);
  });

  it.each([
    ['a freed entry', ' n\r\n', 1, 'f'],
    ['another /Root', '/Root ', 6, '9'],
    ['a smaller /Size', '/Size ', 6, '1'],
    ['a broken /Prev', '/Prev', 4, 'w'],
    // Covered by the time-stamp, which is then not seen: intact at a lower level, so the level is asked for too.
    ["a damaged /ByteRange keyword of the time-stamp", '/ByteRange', 9, 'z'],
  ])('%s in the last cross-reference is refused', async (_name, find, skip, value) => {
    const { text, replaced } = await sample();
    expect(passes(replaced(text.lastIndexOf(find) + skip, value))).toBe(false);
  });

  it('any other digit in the last /Prev is refused', async () => {
    const { text, replaced } = await sample();
    const at = text.lastIndexOf('/Prev ') + 6;
    const digits = /^\d+/.exec(text.slice(at))![0];
    const passing: string[] = [];
    for (let i = 0; i < digits.length; i += 1) {
      for (const value of '0123456789') if (passes(replaced(at + i, value))) passing.push(`${i}:${value}`);
    }
    expect(passing).toEqual([...digits].map((digit, i) => `${i}:${digit}`));
  });

  it('a subsection that counts fewer entries than it holds is refused', async () => {
    const { text, replaced } = await sample();
    const table = text.lastIndexOf('\nxref\n') + 6;
    const head = /^(\d+) (\d+)\n/.exec(text.slice(table))!;
    expect(passes(replaced(table + head[1]!.length + 1, String(Number(head[2]) - 1)))).toBe(false);
  });

  it('no single changed byte after the last time-stamp changes a page and passes', async () => {
    const { sealed, from, replaced } = await sample();
    const shown = await pagesOf(sealed);
    const bad: number[] = [];
    for (let at = from - 1; at < sealed.length; at += 1) {
      const changed = replaced(at, sealed[at] === 0x34 ? '5' : '4');
      if (passes(changed) && (await pagesOf(changed)) !== shown) bad.push(at);
    }
    expect(bad).toEqual([]);
  }, 120_000);
});

describe('a genuine file is not called changed (MUT-2486)', () => {
  const tsa = () => localTimestamper(async () => (await devSigningAuthority()).timestampAuthority);
  const revocation = () => revocationSource({ http: devRevocationHttp(), pause: async () => undefined });
  const seal = async (pdf: Uint8Array, level: 'B-T' | 'B-LT' | 'B-LTA') =>
    signDocument(pdf, { reason: 'r', name: 'n', signedAt: new Date() }, (await devSigningAuthority()).signer, tsa(), { level, original: true, revocation: revocation() });
  const original = async (useObjectStreams: boolean) => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]);
    return doc.save({ useObjectStreams });
  };
  /** An original that was already updated twice before anybody signed it. */
  const updated = async () => {
    let pdf = await original(false);
    for (const title of ['one', 'two']) {
      pdf = await appendRevision(pdf, ({ doc, update }) => {
        const { ref, dict } = catalogOf(doc);
        dict.set(PDFName.of('Lang'), doc.context.obj(title));
        update(ref, dict);
      });
    }
    return pdf;
  };

  it.each(['B-T', 'B-LT', 'B-LTA'] as const)('%s, over a classic table, a cross-reference stream or earlier updates', async (level) => {
    for (const pdf of [await original(false), await original(true), await updated()]) {
      const check = checkSignedPdf(await seal(pdf, level));
      expect(check.problems).toEqual([]);
      expect(check.level).toBe(level);
    }
  });

  it('a second archive time-stamp over a sealed file', async () => {
    const twice = await addArchiveTimestamp(await seal(await original(true), 'B-LTA'), tsa(), revocation());
    const check = checkSignedPdf(twice);
    expect(check.problems).toEqual([]);
    expect(check.signatures.map((s) => s.kind)).toEqual(['signature', 'document-timestamp', 'document-timestamp']);
  });
});

describe('files this signer seals itself (MUT-2486)', () => {
  const lta = async () => {
    const a = await devSigningAuthority();
    return { a, tsa: localTimestamper(async () => a.timestampAuthority), revocation: revocationSource({ http: devRevocationHttp(), pause: async () => undefined }) };
  };

  it('a file time-stamped five times over still passes', async () => {
    const { tsa, revocation } = await lta();
    let pdf = await sealedOnce;
    for (let i = 0; i < 4; i += 1) pdf = await addArchiveTimestamp(pdf, tsa, revocation);
    const check = checkSignedPdf(pdf);
    expect(check.problems).toEqual([]);
    expect(check.level).toBe('B-LTA');
    expect(check.signatures).toHaveLength(6);
  });

  it('one sealed over an original with a cross-reference stream is protected like any other', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]);
    const { a, tsa, revocation } = await lta();
    const sealed = await signDocument(await doc.save({ useObjectStreams: true }), { reason: 'r', name: 'n', signedAt: new Date() }, a.signer, tsa, { level: 'B-LTA', original: true, revocation });
    expect(passes(sealed)).toBe(true);
    const changed = await appendRevision(sealed, ({ doc: d, update }) => {
      const page = d.getPage(0);
      page.node.set(PDFName.of('Rotate'), d.context.obj(90));
      update(page.ref, page.node);
    });
    expect(passes(changed)).toBe(false);
  });
});

/**
 * A signed file as other software may write one (this signer never does): the signed revision ends in a
 * cross-reference stream, or in a table whose trailer says more. Then one classic update after the signature.
 */
async function signedElsewhere(how: { stream: boolean; trailer?: string }, update?: { object?: string; trailer?: string }): Promise<Uint8Array> {
  const zeros = '0'.repeat(16_000);
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>',
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange [0 AAAAAAAAAA BBBBBBBBBB CCCCCCCCCC] /Contents <${zeros}> >>`,
  ];
  let text = '%PDF-1.7\n';
  const offsets = [0];
  for (const [i, body] of bodies.entries()) {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${body}\nendobj\n`;
  }
  const xrefAt = text.length;
  const entry = (offset: number) => `${String(offset).padStart(10, '0')} 00000 n\r\n`;
  if (how.stream) {
    offsets.push(xrefAt);
    const table = Buffer.alloc(offsets.length * 7);
    offsets.forEach((offset, i) => {
      table.writeUInt8(i === 0 ? 0 : 1, i * 7);
      table.writeUInt32BE(offset, i * 7 + 1);
    });
    text += `5 0 obj\n<< /Type /XRef /Size 6 /Root 1 0 R /W [1 4 2] ${how.trailer ?? ''} /Length ${table.length} >>\nstream\n${table.toString('latin1')}\nendstream\nendobj\n`;
  } else {
    text += `xref\n0 5\n0000000000 65535 f\r\n${offsets.slice(1).map(entry).join('')}trailer\n<<\n/Size 6\n/Root 1 0 R\n${how.trailer ?? ''}\n>>\n`;
  }
  text += `startxref\n${xrefAt}\n%%EOF\n`;
  const from = text.indexOf(`<${zeros}>`);
  const to = from + zeros.length + 2;
  const ten = (n: number) => String(n).padEnd(10, ' ');
  text = text.replace('AAAAAAAAAA', ten(from)).replace('BBBBBBBBBB', ten(to)).replace('CCCCCCCCCC', ten(text.length - to));
  const a = await devSigningAuthority();
  const covered = new Uint8Array(Buffer.from(text.slice(0, from) + text.slice(to), 'latin1'));
  const cms = await buildSignedData({ key: a.signer, contentType: OID.data, contentDigest: sha256(covered), timestamp: (d) => localTimestamper(async () => a.timestampAuthority).timestamp(d) });
  text = text.slice(0, from + 1) + Buffer.from(cms).toString('hex').padEnd(zeros.length, '0') + text.slice(to - 1);
  if (update) {
    const objectAt = text.length;
    text += `${update.object ?? '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>'}\nendobj\n`;
    const number = Number(/^\d+/.exec(update.object ?? '3')![0]);
    const at = text.length;
    text += `xref\n${number} 1\n${entry(objectAt)}trailer\n<<\n/Size 10\n${update.trailer ?? '/Root 1 0 R'}\n/Prev ${xrefAt}\n>>\nstartxref\n${at}\n%%EOF\n`;
  }
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

describe('a signed revision this parser cannot read in full, then an update (MUT-2486, Form 101 uploads)', () => {
  const HOW = [
    ['a cross-reference stream', { stream: true }],
    ['a stream that names /XRefStm and /Encrypt', { stream: true, trailer: '/XRefStm 100 /Encrypt 8 0 R' }],
    ['a table with /XRefStm', { stream: false, trailer: '/XRefStm 100' }],
    ['a table with /Encrypt', { stream: false, trailer: '/Encrypt 8 0 R' }],
  ] as const;

  it.each(HOW)('%s: with no update after it, it still passes', async (_name, how) => {
    expect(checkSignedPdf(await signedElsewhere(how)).problems).toEqual([]);
  });

  it.each(HOW)('%s: no update passes, whatever it changes', async (_name, how) => {
    for (const update of [
      { object: '7 0 obj\n<< /Type /Catalog /Pages 2 0 R >>', trailer: '/Root 7 0 R' },
      { object: '1 0 obj\n<< /Type /Catalog /Pages 9 0 R >>' },
      { trailer: '/Root 1 0 R /XRefStm 200' },
      { trailer: '/Root 1 0 R /Encrypt 9 0 R' },
      {},
    ]) {
      expect(checkSignedPdf(await signedElsewhere(how, update)).intact, JSON.stringify(update)).toBe(false);
    }
  });
});
