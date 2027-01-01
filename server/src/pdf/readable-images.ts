import { plainJpeg } from './jpeg.js';
import type { DocDefinition } from './print.js';
import { pngDecodes, PRINT_LIMIT, type PngLimit } from './png.js';

const IMAGE_URL = /^data:image\/[a-z+]+;base64,/;
/** What the engine calls while it draws each page, with nodes as the answer. */
const PER_PAGE = ['header', 'footer', 'background'] as const;

/** A picture the PDF engine can't read. Whoever prints with a logo, signature or stamp prints again without them. */
export class UnreadablePicture extends Error {
  constructor() {
    super('A picture in the document cannot be read');
  }
}

/** The picture as the engine may have it. Throws for one it can't read. */
export function readablePicture(bytes: Uint8Array, limit: PngLimit = PRINT_LIMIT): string {
  if (bytes[0] === 0x89 && pngDecodes(bytes, limit)) return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  const jpeg = plainJpeg(bytes);
  if (!jpeg) throw new UnreadablePicture();
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

/**
 * MUT-2838: every picture is read before the engine gets it. One it can't read would stop the whole server, not only its
 * document; here it throws to the caller. It covers a picture stored before uploads were checked.
 */
export function withReadableImages(definition: DocDefinition): DocDefinition {
  const known = new Map<string, string>();
  const read = (url: string): string => {
    const done = known.get(url) ?? readablePicture(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    known.set(url, done);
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
