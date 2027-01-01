import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plainJpeg } from '../../../pdf/jpeg.js';
import { DOCUMENT_ROOM, plainPng } from '../../../pdf/png.js';
import { inTurn, printPdf } from '../../../pdf/print.js';
import { picturesThatFit, UnreadablePicture } from '../../../pdf/readable-images.js';
import type { LedgerStore } from '../../../repositories/ports.js';
import { renderIssuedWithLogo } from '../../../routes/issuing.js';
import { fixture } from './gate-fixture.js';
import { logoPrints, renderIssuedDocumentPdf } from '../render.js';

/** MUT-2838: a picture is read in full before the PDF engine gets it: the engine throws on a damaged one where nobody can catch it. */
const chunk = (type: string, data: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
};
interface Shape {
  color: 0 | 2 | 3 | 4 | 6;
  bits?: number;
  width?: number;
  height?: number;
  interlaced?: boolean;
  clear?: boolean;
  pixels?: Buffer;
  data?: Buffer;
  /** The picture data in this many chunks. */
  parts?: number;
  /** How much text stands beside it. */
  text?: number;
}
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;
function png({ color, bits = 8, width = 9, height = 9, interlaced = false, clear = false, pixels, data, parts = 1, text = 0 }: Shape): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([bits, color, 0, 0, interlaced ? 1 : 0], 8);
  const rows = (interlaced ? PASSES : ([[0, 0, 1, 1]] as const)).reduce((sum, [x, y, dx, dy]) => sum + (Math.ceil((Math.ceil((width - x) / dx) * bits * CHANNELS[color]) / 8) + 1) * Math.ceil((height - y) / dy), 0);
  const packed = data ?? deflateSync(pixels ?? Buffer.alloc(rows));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...(text ? [chunk('tEXt', Buffer.concat([Buffer.from('Comment\0'), Buffer.alloc(text, 65)]))] : []),
    ...(color === 3 ? [chunk('PLTE', Buffer.from([0, 0, 0, 255, 255, 255]))] : []),
    ...(clear ? [chunk('tRNS', Buffer.from(color === 3 ? [0] : color === 0 ? [0, 0] : [0, 0, 0, 0, 0, 0]))] : []),
    ...Array.from({ length: parts }, (_, i) => chunk('IDAT', packed.subarray(Math.floor((i * packed.length) / parts), Math.floor(((i + 1) * packed.length) / parts)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('whether a logo, signature or stamp prints', () => {
  it.each<[string, Shape]>([
    ['grey', { color: 0 }],
    ['colour', { color: 2 }],
    ['colour with a clear colour', { color: 2, clear: true }],
    ['palette', { color: 3 }],
    ['palette with a clear entry', { color: 3, clear: true }],
    ['two-colour palette with a clear entry, an odd width', { color: 3, bits: 1, clear: true }],
    ['grey with transparency', { color: 4 }],
    ['colour with transparency', { color: 6 }],
    ['16-bit colour with transparency', { color: 6, bits: 16 }],
    ['several chunks', { color: 6, parts: 3 }],
    ['interlaced, with transparency', { color: 6, interlaced: true }],
    ['interlaced, without', { color: 2, interlaced: true }],
    ['16-bit colour', { color: 2, bits: 16 }],
    ['one-bit grey', { color: 0, bits: 1 }],
    ['two-bit grey', { color: 0, bits: 2 }],
    ['four-bit grey', { color: 0, bits: 4 }],
    ['a long text beside it', { color: 6, text: 200_000 }],
    ['a large scan without transparency', { color: 0, bits: 1, width: 4_960, height: 7_016 }],
  ])('a PNG in %s does', async (_name, shape) => {
    expect(await logoPrints(png(shape))).toBe(true);
  });

  it.each<[string, Buffer]>([
    ['damaged picture data', png({ color: 6, data: Buffer.from('not compressed') })],
    ['picture data cut short', png({ color: 6, data: deflateSync(Buffer.alloc(333)).subarray(0, 9) })],
    ['a row filter that does not exist', png({ color: 6, pixels: Buffer.alloc(333, 9) })],
    ['the same in an interlaced file', png({ color: 6, interlaced: true, pixels: Buffer.alloc(400, 9) })],
    ['more data than its size holds', png({ color: 6, pixels: Buffer.alloc(300_000) })],
    ['a size no logo has', png({ color: 6, width: 60_000, height: 60_000, pixels: Buffer.alloc(10) })],
    ['more colour than is kept in memory', png({ color: 6, bits: 16, width: 3_400, height: 3_400, pixels: Buffer.alloc(3_400 * 27_201) })],
    ['a list of clear colours beside its own transparency', png({ color: 6, clear: true })],
    ['the same in grey', png({ color: 4, clear: true })],
    ['few bits for a great many pixels', png({ color: 3, bits: 1, width: 20_000, height: 20_000, clear: true })],
    ['two headers', (() => { const file = png({ color: 3, clear: true }); return Buffer.concat([file.subarray(0, 33), file.subarray(8)]); })()],
    ['no picture data', png({ color: 6, data: Buffer.alloc(0) })],
    ['a chunk longer than the file', (() => { const file = png({ color: 6 }); file.writeUInt32BE(0x7fffffff, 33); return file; })()],
  ])('a PNG with %s doesn’t, and the next logo still does', async (_name, file) => {
    expect(await logoPrints(file)).toBe(false);
    expect(await logoPrints(png({ color: 6 }))).toBe(true);
  });
});

/** A JPEG as far as the engine reads one: what stands before the picture, its size, and some picture data. */
const segment = (marker: number, body: Buffer) => { const head = Buffer.alloc(4); head.writeUInt16BE(marker); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };
const jpeg = (...before: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...before, segment(0xffc0, Buffer.from([8, 0, 9, 0, 16, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
/** Metadata whose tags each point at the same long text of zeros. */
const exif = (tags: [tag: number, type: number, count: number, value: number][], zeros = 0) => {
  const list = Buffer.alloc(tags.length * 12);
  tags.forEach(([tag, type, count, value], i) => { list.writeUInt16BE(tag, i * 12); list.writeUInt16BE(type, i * 12 + 2); list.writeUInt32BE(count, i * 12 + 4); if (type === 3) list.writeUInt16BE(value, i * 12 + 8); else list.writeUInt32BE(value, i * 12 + 8); });
  const size = Buffer.alloc(2);
  size.writeUInt16BE(tags.length);
  return segment(0xffe1, Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'latin1'), size, list, Buffer.alloc(zeros), Buffer.from('x')]));
};

describe('a JPEG', () => {
  it('prints, turned as its metadata says, without the rest of it', async () => {
    expect(await logoPrints(jpeg())).toBe(true);
    const adobe = segment(0xffee, Buffer.from('Adobe'));
    const out = plainJpeg(jpeg(exif([[0x010e, 2, 9, 40], [0x0112, 3, 1, 6]]), adobe))!;
    expect(await logoPrints(out)).toBe(true);
    expect(out.subarray(38)).toEqual(jpeg(adobe).subarray(2));
    expect(out.readUInt16BE(30)).toBe(6);
    expect(plainJpeg(out)).toEqual(out);
    expect(plainJpeg(jpeg(exif([[0x010e, 2, 9, 40]]), adobe))).toEqual(jpeg(adobe));
  });
  it('is turned as the engine turned it: by the first metadata only, whichever way its number is written', () => {
    const turnedBy = (...before: Buffer[]) => { const out = plainJpeg(jpeg(...before))!; return out.readUInt16BE(2) === 0xffe1 ? out.readUInt16BE(30) : 1; };
    const six = exif([[0x0112, 3, 1, 6]]);
    expect(turnedBy(exif([[0x0112, 4, 1, 6]]))).toBe(6);
    expect(turnedBy(segment(0xffe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0')), six)).toBe(1);
    expect(turnedBy(Buffer.from([0xff, 0xff]), six)).toBe(6);
  });
  it('with metadata that would take the engine minutes prints at once', async () => {
    const began = performance.now();
    expect(await logoPrints(jpeg(exif(Array.from({ length: 40 }, () => [0x010e, 2, 60_000, 500]), 60_000)))).toBe(true);
    expect(performance.now() - began).toBeLessThan(2_000);
  });
  it.each<[string, Buffer]>([
    ['cut short', jpeg().subarray(0, 8)],
    ['no size', Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])],
    ['a part longer than the file', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff]), jpeg().subarray(2)])],
  ])('with %s doesn’t', async (_name, file) => {
    expect(await logoPrints(file)).toBe(false);
  });
});

/** MUT-2838: an image stored before uploads were checked. */
describe('a document with a damaged picture', () => {
  const url = (file: Buffer) => `data:image/png;base64,${file.toString('base64')}`;
  const bad = () => ({ image: url(png({ color: 6, data: Buffer.from('not compressed') })), fit: [16, 16] });
  const good = () => ({ image: url(png({ color: 2 })), fit: [16, 16] });
  const pdf = (b: Uint8Array) => Buffer.from(b).toString('latin1', 0, 5);

  it.each<[string, Record<string, unknown>]>([
    ['its content', { content: [{ columns: [good(), { table: { body: [[bad(), good()]] } }] }] }],
    ['its header', { content: [good()], header: () => ({ stack: [bad()] }) }],
    ['its background', { content: [good()], background: () => [bad()] }],
    ['its footer', { content: [good()], footer: () => bad() }],
  ])('fails to its caller when it stands in %s', async (_where, definition) => {
    await expect(printPdf(definition)).rejects.toThrow(UnreadablePicture);
  });
  it('leaves no turn taken: more of them than print at once, and then another', async () => {
    const many = await Promise.allSettled(Array.from({ length: 5 }, () => printPdf({ content: [bad()] })));
    expect(many.map((m) => m.status)).toEqual(Array(5).fill('rejected'));
    expect(pdf(await printPdf({ content: [good()] }))).toBe('%PDF-');
  });
  it('an issued document prints without that picture only, and it is said', async () => {
    const doc = { ...fixture('en', 'CLASSIC', 'BLACK'), issuer: { ...fixture('en', 'CLASSIC', 'BLACK').issuer, logoId: 'l', signatureId: 's', stampId: 't' } };
    const file = { bytes: png({ color: 6, data: Buffer.from('not compressed') }) };
    const store = { issuing: { getLogo: async () => file, getSignImage: async () => ({ bytes: png({ color: 2 }) }) } } as unknown as LedgerStore;
    const logoFailed = vi.fn();
    const render = vi.fn(renderIssuedDocumentPdf);
    const out = await renderIssuedWithLogo(store, { logoFailed } as never, render, doc, { mark: 'COPY', originalNumber: null });
    expect(pdf(out)).toBe('%PDF-');
    expect(render.mock.lastCall![1]).toMatchObject({ logo: null, signatureImage: expect.any(Buffer), stampImage: expect.any(Buffer) });
    expect(logoFailed).toHaveBeenCalledWith(expect.objectContaining({ documentId: doc.id, error: expect.any(UnreadablePicture) }));
  });
});

describe('what the engine gets of a PNG', () => {
  it('pictures too large together: the ones that fit stay, the signature before the logo', () => {
    const big = (): Buffer => png({ color: 4, width: 3_500, height: 3_500 }), small = png({ color: 6 }), sign = big();
    expect(picturesThatFit([sign, small, big()])).toEqual([sign, small, null]);
    expect(picturesThatFit([null, Buffer.from('no'), small])).toEqual([null, null, small]);
  });
  it('a full-colour picture goes without the palette it only suggests', () => {
    const plain = png({ color: 2 }), after = plain.indexOf('IDAT') - 4;
    const suggesting = Buffer.concat([plain.subarray(0, after), chunk('PLTE', Buffer.from([0, 0, 0, 255, 255, 255])), plain.subarray(after)]);
    expect(plainPng(suggesting, { ...DOCUMENT_ROOM })).toEqual(plain);
  });
  it('is the picture itself, without the text beside it', () => {
    expect(plainPng(png({ color: 6, text: 70_000 }), { ...DOCUMENT_ROOM })).toEqual(png({ color: 6 }));
    expect(plainPng(png({ color: 3, clear: true }), { ...DOCUMENT_ROOM })).toEqual(png({ color: 3, clear: true }));
  });
  it('is no more than the document has room for, however many pictures it is', async () => {
    const room = { ...DOCUMENT_ROOM };
    const big = () => png({ color: 4, width: 3_500, height: 3_500 });
    expect(plainPng(big(), room)).not.toBeNull();
    expect(plainPng(big(), room)).toBeNull();
    expect(plainPng(png({ color: 6 }), room)).not.toBeNull();
    // One that is only copied takes none of it.
    expect(plainPng(png({ color: 0, width: 5_000, height: 5_000 }), { bytes: 0, pixels: 0 }, true)).not.toBeNull();
  });
  it('the same picture on every page is counted once', async () => {
    const image = `data:image/png;base64,${png({ color: 4, width: 3_500, height: 3_500 }).toString('base64')}`;
    const page = () => ({ canvas: [{ type: 'rect', x: 0, y: 0, w: 1, h: 1 }] }), footer = () => ({ image, fit: [16, 16] });
    expect((await printPdf({ content: [page(), { ...page(), pageBreak: 'before' }, { ...page(), pageBreak: 'before' }], footer })).length).toBeGreaterThan(0);
  });
});

describe('turns', () => {
  it('are two at most, also for one who comes as another ends', async () => {
    let now = 0, most = 0;
    const draw = () => inTurn(async () => { most = Math.max(most, ++now); await new Promise((r) => setImmediate(r)); now--; });
    const first = [draw(), draw(), draw(), draw()];
    await Promise.all([...first, ...first.map((f) => f.then(draw))]);
    expect(most).toBe(2);
  });
});

describe('a document that never finishes', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('fails after a minute and gives its turn back', async () => {
    vi.useFakeTimers();
    const never = [1, 2].map(() => inTurn(() => new Promise<never>(() => {})).catch((e: Error) => e.message));
    const next = inTurn(async () => 'printed');
    await vi.advanceTimersByTimeAsync(59_000);
    expect(await Promise.race([next, Promise.resolve('waits')])).toBe('waits');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await Promise.all(never)).toEqual(Array(2).fill('The PDF took too long to draw'));
    expect(await next).toBe('printed');
  });
});
