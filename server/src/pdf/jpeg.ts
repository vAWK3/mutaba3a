/** The markers the PDF engine takes a picture's size from. */
const isFrame = (marker: number): boolean => marker >= 0xffc0 && marker <= 0xffcf && marker !== 0xffc4;
const METADATA = 0xffe1;
const ORIENTATION = 0x0112;
/** The type of a number of four bytes. */
const LONG = 4;
const isApp = (marker: number): boolean => marker >= 0xffe0 && marker <= 0xffef;
/** A camera writes some dozens. */
const MAX_TAGS = 200;

/** How the picture is turned (1 to 8), from its metadata; 1 when it isn't said. */
function orientationOf(segment: Buffer): number {
  if (segment.toString('latin1', 4, 10) !== 'Exif\0\0' || segment.length < 18) return 1;
  const tiff = segment.subarray(10);
  const big = tiff.toString('latin1', 0, 2) === 'MM';
  const short = (at: number) => (big ? tiff.readUInt16BE(at) : tiff.readUInt16LE(at));
  const first = big ? tiff.readUInt32BE(4) : tiff.readUInt32LE(4);
  if (first + 2 > tiff.length) return 1;
  for (let i = 0, at = first + 2; i < Math.min(short(first), MAX_TAGS) && at + 12 <= tiff.length; i++, at += 12) {
    if (short(at) === ORIENTATION) { const turned = short(at + (big && short(at + 2) === LONG ? 10 : 8)); return turned >= 1 && turned <= 8 ? turned : 1; }
  }
  return 1;
}

/** Metadata that says only how the picture is turned. */
function orientationSegment(turned: number): Buffer {
  const out = Buffer.alloc(36);
  out.writeUInt16BE(METADATA, 0);
  out.writeUInt16BE(34, 2);
  out.write('Exif\0\0MM', 4, 'latin1');
  out.writeUInt16BE(42, 12);
  out.writeUInt32BE(8, 14);
  out.writeUInt16BE(1, 18);
  out.writeUInt16BE(ORIENTATION, 20);
  out.writeUInt16BE(3, 22);
  out.writeUInt32BE(1, 24);
  out.writeUInt16BE(turned, 28);
  return out;
}

/**
 * MUT-2838: the JPEG as the PDF engine may have it: without its metadata, which the engine reads in a way that can take
 * minutes, and with how it is turned. Null when it has no picture to show.
 */
export function plainJpeg(bytes: Uint8Array): Buffer | null {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8) return null;
  const kept: Buffer[] = [];
  let turned = 1;
  // As the engine: only the first metadata counts, and only before anything else, so a copy is turned as its original was.
  let looking = true;
  for (let at = 2; at + 4 <= file.length; ) {
    const marker = file.readUInt16BE(at);
    if (marker === 0xffff) { at += 1; continue; } // filling between the parts
    if (isFrame(marker)) {
      if (at + 10 > file.length || file.readUInt16BE(at + 5) === 0 || file.readUInt16BE(at + 7) === 0) return null;
      return Buffer.concat([file.subarray(0, 2), ...(turned === 1 ? [] : [orientationSegment(turned)]), ...kept, file.subarray(at)]);
    }
    const end = at + 2 + file.readUInt16BE(at + 2);
    if (marker < 0xff00 || end < at + 4 || end > file.length) return null;
    const segment = file.subarray(at, end);
    if (marker !== METADATA) kept.push(segment);
    else if (looking) turned = orientationOf(segment);
    if (marker === METADATA || !isApp(marker)) looking = false;
    at = end;
  }
  return null;
}
