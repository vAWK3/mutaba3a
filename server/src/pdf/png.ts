import { inflateSync } from 'node:zlib';

/** What a picture may take once opened. The engine keeps some of it per pixel, however few bits a pixel has in the file. */
export interface PngLimit {
  bytes: number;
  pixels: number;
}
/** A new one: 5,000 × 5,000 in colour, or 4,000 × 4,000 with transparency. */
export const UPLOAD_LIMIT: PngLimit = { bytes: 80_000_000, pixels: 25_000_000 };
/** One that is stored already keeps printing up to here. */
export const PRINT_LIMIT: PngLimit = { bytes: 200_000_000, pixels: 50_000_000 };
/** The engine fails on longer text. */
const TEXT_BYTES = 60_000;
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
  data: Buffer;
}

/** The header and the joined image data; null when a chunk runs past the file or the header makes no sense. */
function partsOf(bytes: Uint8Array): PngParts | null {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let header: Omit<PngParts, 'data'> | null = null;
  let alpha = false;
  const data: Buffer[] = [];
  for (let at = 8; at + 12 <= file.length; ) {
    const size = file.readUInt32BE(at);
    const body = at + 8;
    if (body + size + 4 > file.length) return null;
    const type = file.toString('latin1', at + 4, body);
    if (type === 'IHDR') {
      if (size !== 13) return null;
      const channels = CHANNELS[file[body + 9]!];
      const bits = file[body + 8]!;
      if (!channels || ![1, 2, 4, 8, 16].includes(bits)) return null;
      alpha = channels % 2 === 0;
      header = { width: file.readUInt32BE(body), height: file.readUInt32BE(body + 4), depth: bits * channels, interlaced: file[body + 12] === 1 };
    }
    // The engine loses its place on a list of clear colours in a picture that has its own transparency.
    if (type === 'tRNS' && size > 0 && (!header || alpha)) return null;
    if (type === 'tEXt' && size > TEXT_BYTES) return null;
    if (type === 'IDAT') data.push(file.subarray(body, body + size));
    if (type === 'IEND') return header && data.length > 0 ? { ...header, data: Buffer.concat(data) } : null;
    at = body + size + 4;
  }
  return null;
}

/**
 * MUT-2838: whether the PNG's pixels can be read. The PDF engine reads them in a callback of its own: what it throws there
 * reaches no caller, so a damaged file has to be kept from it.
 */
export function pngDecodes(bytes: Uint8Array, limit: PngLimit = PRINT_LIMIT): boolean {
  const png = partsOf(bytes);
  if (!png || png.width === 0 || png.height === 0 || png.width * png.height > limit.pixels) return false;
  const passes = (png.interlaced ? INTERLACED : ([[0, 0, 1, 1]] as const)).map(([x, y, dx, dy]) => ({
    row: Math.ceil((Math.max(0, Math.ceil((png.width - x) / dx)) * png.depth) / 8),
    rows: Math.max(0, Math.ceil((png.height - y) / dy)),
  }));
  const size = passes.reduce((sum, { row, rows }) => sum + (row + 1) * rows, 0);
  if (size > limit.bytes) return false;
  let pixels: Buffer;
  try {
    pixels = inflateSync(png.data, { maxOutputLength: size + TRAILING_BYTES });
  } catch {
    return false;
  }
  // Each row starts with how it was filtered: 0 to 4. The engine steps through every pass, also one without columns.
  let at = 0;
  for (const { row, rows } of passes) {
    for (let i = 0; i < rows && at < pixels.length; i++, at += row + 1) if (pixels[at]! > 4) return false;
  }
  return true;
}
