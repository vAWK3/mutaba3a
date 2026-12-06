import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_SOURCE_BYTES, THUMBNAIL_MAX_SIDE } from '../keys.js';
import { renderThumbnail } from '../render.js';
import { createRenderSandbox } from '../sandbox.js';

/** MUT-1332 (ADR-462): the renderer and its worker-thread sandbox, on the QA receipt fixtures. */
const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../qa/fixtures/receipts');
const fixture = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)));

async function webpSize(webp: Uint8Array) {
  const meta = await sharp(webp).metadata();
  return { format: meta.format, width: meta.width ?? 0, height: meta.height ?? 0 };
}

describe('renderThumbnail', () => {
  it("draws a PDF's first page as a WebP at most 480 px on its longest side", async () => {
    const result = await renderThumbnail(fixture('syn-vendor-invoice-reg-en.pdf'), 'application/pdf');
    expect(result.kind).toBe('READY');
    if (result.kind !== 'READY') return;
    const size = await webpSize(result.webp);
    expect(size.format).toBe('webp');
    expect(Math.max(size.width, size.height)).toBe(THUMBNAIL_MAX_SIDE);
  }, 30_000);

  it('turns a photo upright from its EXIF orientation, and shrinks a PNG', async () => {
    const photo = fixture('syn-025-en-photo-sideways.jpg');
    const raw = await sharp(photo).metadata();
    const result = await renderThumbnail(photo, 'image/jpeg');
    expect(result.kind).toBe('READY');
    if (result.kind !== 'READY') return;
    const size = await webpSize(result.webp);
    // Orientations 5-8 swap the stored width and height.
    const swapped = (raw.orientation ?? 1) >= 5;
    const [w, h] = swapped ? [raw.height!, raw.width!] : [raw.width!, raw.height!];
    expect(Math.sign(size.width - size.height)).toBe(Math.sign(w - h));
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(THUMBNAIL_MAX_SIDE);
    expect((await renderThumbnail(fixture('syn-faded-slip.png'), 'image/png')).kind).toBe('READY');
  });

  it('refuses what it cannot or should not draw, with a code and no text from the file', async () => {
    expect(await renderThumbnail(new Uint8Array([1, 2, 3]), 'image/heic')).toEqual({ kind: 'UNSUPPORTED', code: 'mime' });
    expect(await renderThumbnail(new Uint8Array(MAX_SOURCE_BYTES + 1), 'application/pdf')).toEqual({ kind: 'TOO_LARGE', code: 'bytes' });
    expect(await renderThumbnail(new TextEncoder().encode('%PDF-1.4 not really'), 'application/pdf')).toMatchObject({ kind: 'FAILED' });
    expect(await renderThumbnail(new TextEncoder().encode('not a jpeg'), 'image/jpeg')).toMatchObject({ kind: 'FAILED', code: 'render' });
  });
});

describe('the render sandbox (worker thread)', () => {
  it('renders a PDF in a worker and hands the WebP back', async () => {
    const result = await createRenderSandbox()(fixture('syn-vendor-invoice-reg-en.pdf'), 'application/pdf');
    expect(result.kind).toBe('READY');
  }, 30_000);

  it('stops a render past its time limit: FAILED timeout', async () => {
    const result = await createRenderSandbox({ timeoutMs: 1 })(fixture('syn-vendor-invoice-reg-en.pdf'), 'application/pdf');
    expect(result).toEqual({ kind: 'FAILED', code: 'timeout' });
  }, 30_000);
});
