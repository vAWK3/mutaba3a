import { plainJpeg } from './jpeg.js';
import type { DocDefinition } from './print.js';
import { DOCUMENT_ROOM, plainPng, type PngRoom } from './png.js';

const IMAGE_URL = /^data:image\/[a-z+]+;base64,/;
/** What the engine calls while it draws each page, with nodes as the answer. */
const PER_PAGE = ['header', 'footer', 'background'] as const;

/** A picture the PDF engine can't read. Whoever prints with a logo, signature or stamp prints again without them. */
export class UnreadablePicture extends Error {
  constructor() {
    super('A picture in the document cannot be read');
  }
}

/** The picture as the engine may have it. Throws for one it can't read, or that `room` is too small for. */
export function readablePicture(bytes: Uint8Array, room: PngRoom, stored = false): string {
  const png = bytes[0] === 0x89;
  const plain = png ? plainPng(bytes, room, stored) : plainJpeg(bytes);
  if (!plain) throw new UnreadablePicture();
  return `data:image/${png ? 'png' : 'jpeg'};base64,${plain.toString('base64')}`;
}

/** One document's stored pictures, in the order that matters: null for one that can't be read or that the ones before it leave no room for. */
export function picturesThatFit(pictures: readonly (Uint8Array | null)[]): (Uint8Array | null)[] {
  const room = { ...DOCUMENT_ROOM };
  return pictures.map((bytes) => {
    if (!bytes) return null;
    try {
      readablePicture(bytes, room, true);
      return bytes;
    } catch {
      return null;
    }
  });
}

/**
 * MUT-2838: every picture is read before the engine gets it. One it can't read would stop the whole server, not only its
 * document; here it throws to the caller. It covers a picture stored before uploads were checked.
 */
export function withReadableImages(definition: DocDefinition): DocDefinition {
  const known = new Map<string, string>();
  const room = { ...DOCUMENT_ROOM };
  const read = (url: string): string => {
    const done = known.get(url) ?? readablePicture(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'), room, true);
    known.set(url, done);
    known.set(done, done); // a node drawn again on the next page
    return done;
  };
  const check = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(check);
    if (node === null || typeof node !== 'object' || Buffer.isBuffer(node)) return;
    const o = node as Record<string, unknown>;
    if (typeof o.image === 'string' && IMAGE_URL.test(o.image)) o.image = read(o.image);
    Object.values(o).forEach(check);
  };
  const perPage = Object.fromEntries(
    PER_PAGE.flatMap((part) => {
      const draw = definition[part];
      if (typeof draw !== 'function') return [];
      return [[part, (...page: unknown[]) => {
        const node: unknown = draw(...page);
        check(node);
        return node;
      }]];
    }),
  );
  check(definition);
  return { ...definition, ...perPage };
}
