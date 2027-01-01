import { inflateSync } from 'node:zlib';

/**
 * What pictures may take once the engine opens them. It opens those with transparency and the interlaced ones, holds each
 * about three times over, and keeps some of it per pixel, however few bits a pixel has in the file.
 */
export interface PngRoom {
  bytes: number;
  pixels: number;
}
/** A new picture: 4,000 × 4,000 with transparency. */
export const UPLOAD_ROOM: Readonly<PngRoom> = { bytes: 64_100_000, pixels: 16_000_000 };
/** All the pictures of one document together: two documents print at once, in a server with 1 GB. */
export const DOCUMENT_ROOM: Readonly<PngRoom> = { bytes: 80_000_000, pixels: 20_000_000 };
/** The engine copies any other picture as it is, so only reading it here takes room. */
const COPIED_BYTES = 80_000_000;
/** All the engine needs. The rest it skips, and long text makes it fail. */
const KEPT = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'];
/** Some encoders leave bytes after the last row. */
const TRAILING_BYTES = 64 * 1024;
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Adam7: each pass's first column and row, then its steps. */
const INTERLACED = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

interface PngParts {
  width: number;
  height: number;
  /** Bits of one pixel. */
  depth: number;
  interlaced: boolean;
  /** Whether the engine opens it, rather than copy it. */
  opened: boolean;
  data: Buffer;
  /** The file with only what the engine needs. */
  plain: Buffer;
}

/** The header and the joined image data; null when a chunk runs past the file or the header makes no sense. */
function partsOf(bytes: Uint8Array): PngParts | null {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let header: Omit<PngParts, 'data' | 'plain'> | null = null;
  let alpha = false;
  let palette = false;
  const kept: Buffer[] = [file.subarray(0, 8)];
  const data: Buffer[] = [];
  for (let at = 8; at + 12 <= file.length; ) {
    const size = file.readUInt32BE(at);
    const body = at + 8;
    if (body + size + 4 > file.length) return null;
    const type = file.toString('latin1', at + 4, body);
    if (type === 'IHDR') {
      if (size !== 13 || header) return null;
      const channels = CHANNELS[file[body + 9]!];
      const bits = file[body + 8]!;
      if (!channels || ![1, 2, 4, 8, 16].includes(bits)) return null;
      alpha = channels % 2 === 0;
      palette = file[body + 9] === 3;
      const interlaced = file[body + 12] === 1;
      header = { width: file.readUInt32BE(body), height: file.readUInt32BE(body + 4), depth: bits * channels, interlaced, opened: alpha || interlaced };
    }
    // The engine loses its place on a list of clear colours in a picture that has its own transparency.
    if (type === 'tRNS' && size > 0 && (!header || alpha)) return null;
    // Clear entries of a palette are looked up pixel by pixel; one clear colour is only named.
    if (type === 'tRNS' && header && palette) header.opened = true;
    // A full-colour picture may suggest a palette: the engine would take it for one drawn from it.
    if (KEPT.includes(type) && (type !== 'PLTE' || palette)) kept.push(file.subarray(at, body + size + 4));
    if (type === 'IDAT') data.push(file.subarray(body, body + size));
    if (type === 'IEND') return header && data.length > 0 ? { ...header, data: Buffer.concat(data), plain: Buffer.concat(kept) } : null;
    at = body + size + 4;
  }
  return null;
}

/**
 * MUT-2838: the PNG as the PDF engine may have it, or null when its pixels can't be read. The engine reads them in a
 * callback of its own: what it throws there reaches no caller, so a damaged file has to be kept from it. What the picture
 * takes is taken off `room`. `stored`: one the engine only copies is not read, and prints as it always did.
 */
export function plainPng(bytes: Uint8Array, room: PngRoom, stored = false): Buffer | null {
  const png = partsOf(bytes);
  if (!png || png.width === 0 || png.height === 0) return null;
  if (!png.opened) return stored || decodes(png, COPIED_BYTES) !== null ? png.plain : null;
  const pixels = png.width * png.height;
  const size = pixels > room.pixels ? null : decodes(png, room.bytes);
  if (size === null) return null;
  room.pixels -= pixels;
  room.bytes -= size;
  return png.plain;
}

/** How much the picture's data is once opened; null when it can't be read or is over `most`. */
function decodes(png: PngParts, most: number): number | null {
  const passes = (png.interlaced ? INTERLACED : ([[0, 0, 1, 1]] as const)).map(([x, y, dx, dy]) => ({
    row: Math.ceil((Math.max(0, Math.ceil((png.width - x) / dx)) * png.depth) / 8),
    rows: Math.max(0, Math.ceil((png.height - y) / dy)),
  }));
  const size = passes.reduce((sum, { row, rows }) => sum + (row + 1) * rows, 0);
  if (size > most) return null;
  let pixels: Buffer;
  try {
    pixels = inflateSync(png.data, { maxOutputLength: size + TRAILING_BYTES });
  } catch {
    return null;
  }
  // Each row starts with how it was filtered: 0 to 4. The engine steps through every pass, also one without columns.
  let at = 0;
  for (const { row, rows } of passes) {
    for (let i = 0; i < rows && at < pixels.length; i++, at += row + 1) if (pixels[at]! > 4) return null;
  }
  return size;
}
