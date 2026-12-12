import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

/** MUT-1616: PDF page → PNG → pixel comparison, with no new dependency (pdfjs-dist and @napi-rs/canvas are the server's). */
export const SCALE = 1;
/** A channel may differ by this much (anti-aliasing) before the pixel counts as different. */
export const CHANNEL_TOLERANCE = 24;
/** The share of pixels that may differ before the page counts as changed. */
export const MAX_DIFFERENT_SHARE = 0.001;

export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export async function renderPage(bytes: Uint8Array, pageNumber = 1): Promise<Raster> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, verbosity: 0 }).promise;
  try {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: SCALE });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context as never, canvas: canvas as never, viewport }).promise;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: image.data };
  } finally {
    await pdf.destroy();
  }
}

export function toPng(raster: Raster): Buffer {
  const canvas = createCanvas(raster.width, raster.height);
  const context = canvas.getContext('2d');
  const image = context.createImageData(raster.width, raster.height);
  image.data.set(raster.data);
  context.putImageData(image, 0, 0);
  return canvas.toBuffer('image/png');
}

async function fromPng(png: Buffer): Promise<Raster> {
  const image = await loadImage(png);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data };
}

/** The share of pixels whose RGBA differs by more than the tolerance on any channel; 1 when the sizes differ. */
export function differentShare(a: Raster, b: Raster): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let different = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i]! - b.data[i]!) > CHANNEL_TOLERANCE || Math.abs(a.data[i + 1]! - b.data[i + 1]!) > CHANNEL_TOLERANCE || Math.abs(a.data[i + 2]! - b.data[i + 2]!) > CHANNEL_TOLERANCE || Math.abs(a.data[i + 3]! - b.data[i + 3]!) > CHANNEL_TOLERANCE) different += 1;
  }
  return different / (a.width * a.height);
}

/**
 * Compare a render with its committed baseline. `UPDATE_VISUAL=1` writes the baseline instead (the only way one changes);
 * a missing baseline fails. On a mismatch the new render is written beside it as `<name>.actual.png` (git-ignored).
 */
export async function expectMatchesBaseline(dir: string, name: string, actual: Raster): Promise<{ share: number }> {
  const file = path.join(dir, `${name}.png`);
  if (process.env.UPDATE_VISUAL === '1') {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, toPng(actual));
    return { share: 0 };
  }
  if (!existsSync(file)) throw new Error(`No baseline ${name}.png; run with UPDATE_VISUAL=1 to create it`);
  const share = differentShare(actual, await fromPng(readFileSync(file)));
  if (share > MAX_DIFFERENT_SHARE) writeFileSync(path.join(dir, `${name}.actual.png`), toPng(actual));
  return { share };
}

/** Grey level (0 to 1, relative luminance) of every pixel. */
export function greyOf(raster: Raster): Float32Array {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const grey = new Float32Array(raster.width * raster.height);
  for (let i = 0; i < grey.length; i += 1) grey[i] = 0.2126 * lin(raster.data[i * 4]!) + 0.7152 * lin(raster.data[i * 4 + 1]!) + 0.0722 * lin(raster.data[i * 4 + 2]!);
  return grey;
}

export const contrastOf = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
