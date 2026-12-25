import { htmlToText, type MimePart } from './mime.js';

/**
 * ADR-783: a receipt attached as an HTML page (.htm / .html), the way government bodies issue them. The page is read as
 * text only and drawn as a PDF (body-pdf.ts): no script, style, image, link or remote resource in it is run or fetched.
 */

/** Exchange adds empty ATT00001.htm parts around attachments: never a receipt. */
const EXCHANGE_FILLER = /^ATT\d+\.html?$/i;
const HTML_NAME = /\.x?html?$/i;
const HTML_TYPES: ReadonlySet<string> = new Set(['text/html', 'application/xhtml+xml']);
/** Less text than this, or no digit at all, is a viewer page or a cover, not a receipt. */
const MIN_TEXT_CHARS = 20;
const META_WINDOW = 4096;

export function isHtmlAttachment(part: Pick<MimePart, 'contentType' | 'filename'>): boolean {
  const name = part.filename?.trim() ?? '';
  return !EXCHANGE_FILLER.test(name) && (HTML_TYPES.has(part.contentType) || HTML_NAME.test(name));
}

function decodeAs(bytes: Uint8Array, label: string | undefined, fatal = false): string | null {
  if (!label) return null;
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

/** By byte order mark, then as UTF-8 when it is valid, then what the page or the mail names, then windows-1255 (Israeli systems). */
function decodePage(bytes: Uint8Array, charset: string | undefined): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeAs(bytes, 'utf-16le') ?? '';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeAs(bytes, 'utf-16be') ?? '';
  const utf8 = decodeAs(bytes, 'utf-8', true);
  if (utf8 !== null) return utf8;
  const head = Buffer.from(bytes.subarray(0, META_WINDOW)).toString('latin1');
  const named = /charset\s{0,5}=\s{0,5}["']?([\w-]{2,30})/i.exec(head)?.[1];
  return decodeAs(bytes, named) ?? decodeAs(bytes, charset) ?? decodeAs(bytes, 'windows-1255') ?? '';
}

/** Without its comments, which may hold whole rows nobody was shown. One pass; an unclosed comment stays. */
function withoutComments(page: string): string {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const open = page.indexOf('<!--', from);
    const close = open === -1 ? -1 : page.indexOf('-->', open + 4);
    if (close === -1) break;
    out.push(page.slice(from, open));
    from = close + 3;
  }
  out.push(page.slice(from));
  return out.join('');
}

/** The page's words: a table row stays one line with its cells apart; the source's own line breaks mean nothing. */
export function htmlAttachmentText(bytes: Uint8Array, charset?: string): string {
  const page = withoutComments(decodePage(bytes, charset)).replace(/\s+/g, ' ').replace(/<\/t[dh] ?>/gi, '   $&');
  return htmlToText(page)
    .split('\n')
    .map((line) => line.trim().replace(/ {3,}/g, '   '))
    .filter((line) => line !== '')
    .join('\n');
}

export const readsAsReceipt = (text: string): boolean => text.length >= MIN_TEXT_CHARS && /\d/.test(text);
