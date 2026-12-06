import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRenderable, MAX_SOURCE_BYTES, THUMBNAIL_MAX_SIDE } from './keys.js';

/**
 * MUT-1332 (ADR-462): one receipt's thumbnail: a WebP whose longest side is at most 480 px, from a PDF's first page or
 * an image (EXIF orientation applied). Pure apart from the native libraries; it runs inside the worker thread
 * (`worker.ts`), never on the API's own thread, so a hostile file can cost at most the worker's heap and time.
 *
 * pdfjs runs with eval, font faces and XFA off and no worker of its own (we are one). Fonts a PDF does not embed come
 * from pdfjs's own standard-font files, never the system's.
 */
/** The page is drawn at twice the thumbnail size, then downscaled, for legible text. */
const PDF_RENDER_SIDE = THUMBNAIL_MAX_SIDE * 2;
/** A page drawn above this many pixels is drawn smaller (a poster-sized page can't take the heap). */
export const MAX_RENDER_PIXELS = 20_000_000;
/** sharp refuses decoding an image larger than this (a decompression bomb). */
const MAX_INPUT_PIXELS = 50_000_000;
const WEBP_QUALITY = 72;

export type ThumbnailFailure = 'UNSUPPORTED' | 'TOO_LARGE' | 'FAILED';
export type RenderResult = { kind: 'READY'; webp: Uint8Array; width: number; height: number } | { kind: ThumbnailFailure; code: string };

export async function renderThumbnail(bytes: Uint8Array, mimeType: string): Promise<RenderResult> {
  if (!isRenderable(mimeType)) return { kind: 'UNSUPPORTED', code: 'mime' };
  if (bytes.byteLength > MAX_SOURCE_BYTES) return { kind: 'TOO_LARGE', code: 'bytes' };
  try {
    const raster = mimeType === 'application/pdf' ? await firstPagePng(bytes) : bytes;
    if (raster === null) return { kind: 'FAILED', code: 'no_page' };
    return await toWebp(raster);
  } catch (err) {
    // A code only: never the file's text or a library message that might quote it.
    return { kind: 'FAILED', code: err instanceof Error && err.name === 'PasswordException' ? 'encrypted' : 'render' };
  }
}

async function toWebp(raster: Uint8Array): Promise<RenderResult> {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(raster, { limitInputPixels: MAX_INPUT_PIXELS, animated: false })
    .rotate()
    .resize({ width: THUMBNAIL_MAX_SIDE, height: THUMBNAIL_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { kind: 'READY', webp: new Uint8Array(data), width: info.width, height: info.height };
}

function pdfjsAssets(): { standardFontDataUrl: string; cMapUrl: string } {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return { standardFontDataUrl: `${pathToFileURL(join(root, 'standard_fonts')).href}/`, cMapUrl: `${pathToFileURL(join(root, 'cmaps')).href}/` };
}

/** Page 1 of the PDF as a PNG, at most PDF_RENDER_SIDE on its longest side and MAX_RENDER_PIXELS in all. */
async function firstPagePng(bytes: Uint8Array): Promise<Uint8Array | null> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const assets = pdfjsAssets();
  const task = pdfjs.getDocument({
    // pdfjs takes ownership of (and detaches) the buffer it is given.
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    standardFontDataUrl: assets.standardFontDataUrl,
    cMapUrl: assets.cMapUrl,
    cMapPacked: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages < 1) return null;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const longest = Math.max(base.width, base.height);
    if (!(longest > 0)) return null;
    const scale = Math.min(PDF_RENDER_SIDE / longest, Math.sqrt(MAX_RENDER_PIXELS / (base.width * base.height)));
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    const context = canvas.getContext('2d');
    // A receipt with a transparent background reads as white, as on paper.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    // @napi-rs/canvas is pdfjs's own Node canvas; its types are not the DOM's.
    await page.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<typeof page.render>[0]).promise;
    return new Uint8Array(await canvas.encode('png'));
  } finally {
    await doc.destroy();
  }
}
