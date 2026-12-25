/**
 * MUT-1073 (epic MUT-1067, spike MUT-1068): a small MIME reader for inbound mail. MUT-1129: header decoding (RFC 2047 words,
 * RFC 2231 parameters) is libmime's, mailparser's own decoder; the tree walk stays here (sync, bounded, byte-exact).
 *
 * The message is held as a latin1 ("binary") string: one char per byte, so the DKIM body hash and header
 * canonicalisation in auth.ts see the exact bytes that were signed, and attachments decode back to the same bytes.
 * Text is turned into Unicode only where a person's words are read (subjects, filenames, the body text), by charset.
 *
 * Not mailparser: the intake and its tests are synchronous and byte-exact (DKIM needs the bytes), mailparser is async.
 * It reads what the intake needs and refuses the rest: headers in
 * order with their raw form, multipart trees (bounded depth and part count), base64 / quoted-printable / 7bit / 8bit
 * bodies, RFC 2047 encoded words, RFC 2231 parameters, and message/rfc822 parts (a forward as attachment).
 */

import { Libmime } from 'libmime';

export interface Header {
  /** The header as received, folded lines included, with its trailing CRLF. */
  raw: string;
  name: string;
  /** Lower-case name. */
  key: string;
  /** Everything after the colon, folding kept, no trailing CRLF. */
  value: string;
}

export interface Message {
  headers: Header[];
  /** latin1 string, CRLF line ends. */
  body: string;
  /** MUT-1140: set when the header block went past a cap; `headers` is then empty (never a partial block). */
  refused?: HeaderRefusal;
}

/** Why a header block was refused: more fields, or more bytes, than any real mail carries. */
export type HeaderRefusal = 'HEADERS_TOO_MANY' | 'HEADERS_TOO_LARGE';

/** Bounds against a hostile tree: deeper or wider than any real mail client builds. */
export const MAX_MIME_DEPTH = 8;
export const MAX_MIME_PARTS = 200;
/** MUT-1140: a real header block (a long Received/ARC chain included) stays well under both. */
export const MAX_HEADER_FIELDS = 300;
export const MAX_HEADER_BYTES = 128 * 1024;

export function toBinary(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
}

export function splitMessage(raw: string): Message {
  const s = raw.replace(/\r?\n/g, '\r\n');
  const idx = s.indexOf('\r\n\r\n');
  const head = idx === -1 ? s : s.slice(0, idx + 2);
  const body = idx === -1 ? '' : s.slice(idx + 4);
  if (head.length > MAX_HEADER_BYTES) return { headers: [], body: '', refused: 'HEADERS_TOO_LARGE' };
  const headers: Header[] = [];
  for (const line of head.split(/(?<=\r\n)/)) {
    if (line === '') continue;
    const last = headers[headers.length - 1];
    if (/^[ \t]/.test(line) && last) {
      last.raw += line;
      continue;
    }
    headers.push({ raw: line, name: '', key: '', value: '' });
  }
  if (headers.length > MAX_HEADER_FIELDS) return { headers: [], body: '', refused: 'HEADERS_TOO_MANY' };
  const out: Header[] = [];
  for (const h of headers) {
    const c = h.raw.indexOf(':');
    if (c <= 0) continue; // not a header line (mbox "From " line, garbage): never matched by name
    h.name = h.raw.slice(0, c).trim();
    h.key = h.name.toLowerCase();
    h.value = h.raw.slice(c + 1).replace(/\r\n$/, '');
    out.push(h);
  }
  return { headers: out, body };
}

export const unfold = (v: string): string => v.replace(/\r\n(?=[ \t])/g, '').trim();
export const firstHeader = (msg: Pick<Message, 'headers'>, key: string): Header | undefined => msg.headers.find((h) => h.key === key);
export const allHeaders = (msg: Pick<Message, 'headers'>, key: string): Header[] => msg.headers.filter((h) => h.key === key);

/** `a=b; c=d` tag lists (DKIM, ARC, DMARC). */
export function parseTags(value: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of unfold(value).split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// ---------- charsets and encoded words ----------

/** Bytes (as a latin1 string) to Unicode by charset; an unknown charset falls back to UTF-8, then latin1. */
export function decodeCharset(binary: string, charset: string | undefined): string {
  const bytes = Buffer.from(binary, 'latin1');
  const label = (charset ?? 'utf-8').trim().toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      return binary;
    }
  }
}

const libmime = new Libmime();

/** RFC 2047 encoded words (`=?charset?B|Q?text?=`), by libmime (mailparser's own header decoder). */
export function decodeWords(value: string): string {
  return libmime.decodeWords(value);
}

/** A header's own text, unfolded, encoded words decoded (raw 8-bit UTF-8 headers decoded as UTF-8). */
export function headerText(msg: Pick<Message, 'headers'>, key: string): string | null {
  const h = firstHeader(msg, key);
  if (!h) return null;
  const v = unfold(h.value);
  // eslint-disable-next-line no-control-regex
  return decodeWords(/[^\x00-\x7f]/.test(v) ? decodeCharset(v, 'utf-8') : v);
}

// ---------- structured header values ----------

export interface HeaderValue {
  value: string;
  params: Record<string, string>;
}

/** `type/sub; a=b; c="d"` with RFC 2231 continuations (`name*0*=`, `name*1=`) and charsets (`name*=utf-8''…`), by libmime. */
export function parseHeaderValue(raw: string): HeaderValue {
  const parsed = libmime.parseHeaderValue(unfold(raw));
  const params: Record<string, string> = {};
  for (const [name, v] of Object.entries(parsed.params)) params[name.toLowerCase()] = v;
  return { value: parsed.value.trim().toLowerCase(), params };
}

// ---------- the MIME tree ----------

export interface MimePart {
  /** Lower-case `type/subtype`; text/plain when absent (RFC 2045). */
  contentType: string;
  params: Record<string, string>;
  disposition: 'attachment' | 'inline' | null;
  filename: string | null;
  /** Without the angle brackets, lower-case. */
  contentId: string | null;
  /** Lower-case transfer encoding. */
  encoding: string;
  headers: Header[];
  /** The part's body as received (latin1). */
  rawBody: string;
  /** multipart/*: its children. */
  children: MimePart[];
  /** message/rfc822: the enclosed message, parsed. */
  message: { msg: Message; root: MimePart } | null;
}

function partOf(headers: Header[], body: string, counter: { n: number }, depth: number, defaultType = 'text/plain'): MimePart {
  counter.n += 1;
  const ct = firstHeader({ headers }, 'content-type');
  const { value: type, params } = ct ? parseHeaderValue(ct.value) : { value: defaultType, params: {} };
  const cd = firstHeader({ headers }, 'content-disposition');
  const disp = cd ? parseHeaderValue(cd.value) : null;
  const disposition = disp?.value === 'attachment' ? 'attachment' : disp?.value === 'inline' ? 'inline' : null;
  const rawName = disp?.params.filename ?? params.name ?? null;
  const cid = firstHeader({ headers }, 'content-id');
  const part: MimePart = {
    contentType: type || defaultType,
    params,
    disposition,
    filename: rawName ? decodeWords(rawName) : null,
    contentId: cid ? unfold(cid.value).replace(/^<|>$/g, '').toLowerCase() : null,
    encoding: (firstHeader({ headers }, 'content-transfer-encoding') ? unfold(firstHeader({ headers }, 'content-transfer-encoding')!.value) : '7bit').toLowerCase(),
    headers,
    rawBody: body,
    children: [],
    message: null,
  };
  if (depth >= MAX_MIME_DEPTH || counter.n >= MAX_MIME_PARTS) return part;
  if (part.contentType.startsWith('multipart/') && params.boundary) {
    const childDefault = part.contentType === 'multipart/digest' ? 'message/rfc822' : 'text/plain';
    for (const chunk of splitMultipart(body, params.boundary)) {
      if (counter.n >= MAX_MIME_PARTS) break;
      const m = splitMessage(chunk);
      part.children.push(partOf(m.headers, m.body, counter, depth + 1, childDefault));
    }
  } else if (part.contentType === 'message/rfc822') {
    const inner = splitMessage(decodeBinary(part));
    part.message = { msg: inner, root: partOf(inner.headers, inner.body, counter, depth + 1) };
  }
  return part;
}

function splitMultipart(body: string, boundary: string): string[] {
  const delimiter = `--${boundary}`;
  const lines = body.split('\r\n');
  const chunks: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    const trimmed = line.replace(/[ \t]+$/, '');
    if (trimmed === delimiter || trimmed === `${delimiter}--`) {
      if (current) chunks.push(current.join('\r\n'));
      if (trimmed.endsWith('--') && trimmed !== delimiter) return chunks;
      current = [];
      continue;
    }
    current?.push(line);
  }
  if (current) chunks.push(current.join('\r\n'));
  return chunks;
}

export function parseMime(msg: Message): MimePart {
  return partOf(msg.headers, msg.body, { n: 0 }, 0);
}

/** The part's decoded bytes, as a latin1 string. */
export function decodeBinary(part: Pick<MimePart, 'encoding' | 'rawBody'>): string {
  if (part.encoding === 'base64') return Buffer.from(part.rawBody.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('latin1');
  if (part.encoding === 'quoted-printable') return part.rawBody.replace(/=\r\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  return part.rawBody;
}

export function decodeBytes(part: Pick<MimePart, 'encoding' | 'rawBody'>): Buffer {
  return Buffer.from(decodeBinary(part), 'latin1');
}

/**
 * Every leaf part, depth first, entering multiparts and message/rfc822 parts (a forward as attachment carries the
 * receipt inside it). The enclosed message's own header block is reported through `enclosed`.
 */
export function leafParts(root: MimePart): MimePart[] {
  const out: MimePart[] = [];
  const walk = (p: MimePart) => {
    if (p.children.length > 0) p.children.forEach(walk);
    else if (p.message) walk(p.message.root);
    else out.push(p);
  };
  walk(root);
  return out;
}

/** The enclosed messages (message/rfc822 parts), outermost first. */
export function enclosedMessages(root: MimePart): Message[] {
  const out: Message[] = [];
  const walk = (p: MimePart) => {
    if (p.message) {
      out.push(p.message.msg);
      walk(p.message.root);
    }
    p.children.forEach(walk);
  };
  walk(root);
  return out;
}

/** A body part (not an attachment) of this subtype, decoded to Unicode; the first one found. */
export function bodyText(root: MimePart, subtype: 'plain' | 'html'): string | null {
  const isBody = (p: MimePart) => p.contentType === `text/${subtype}` && p.disposition !== 'attachment' && !p.filename;
  const walk = (p: MimePart): string | null => {
    if (p.children.length === 0 && !p.message) return isBody(p) ? decodeCharset(decodeBinary(p), p.params.charset) : null;
    for (const c of p.children) {
      const t = walk(c);
      if (t !== null) return t;
    }
    return null; // never descend into a forwarded-as-attachment message for the outer body
  };
  return walk(root);
}

const BLOCK_TAGS = ['script', 'style', 'head'];
const CLOSERS = /^<\/(p|div|tr|li|h[1-6]|blockquote)>$/i;
const BR = /^<br\s*\/?>$/i;

/**
 * HTML to plain lines, for the forward-block reader and the interim body render. Never used to show HTML.
 * MUT-1139: one linear pass. The earlier chain of lazy regexes rescanned to the end of the input from every unclosed
 * `<script` or `<` (quadratic: 280 KB took 8.7 s), and the sender is anyone with a verified address.
 */
export function htmlToText(html: string): string {
  const lower = html.toLowerCase();
  // A name whose closing tag is not found after position p has none after any later position either: never search again.
  const noClose = new Set<string>();
  let noGt = false;
  const out: string[] = [];
  let i = 0;
  let textFrom = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    i = lt + 1;
    // <script>/<style>/<head> blocks go entirely, but only when they are closed (an unclosed one is an ordinary tag).
    let skipped = false;
    for (const name of BLOCK_TAGS) {
      if (noClose.has(name) || !lower.startsWith(name, lt + 1)) continue;
      const after = lower.charCodeAt(lt + 1 + name.length);
      if ((after >= 48 && after <= 57) || (after >= 97 && after <= 122) || after === 95) continue; // no word boundary: <header>
      const close = lower.indexOf(`</${name}>`, lt + 1 + name.length);
      if (close === -1) {
        noClose.add(name);
        continue;
      }
      out.push(html.slice(textFrom, lt));
      i = textFrom = close + name.length + 3;
      skipped = true;
      break;
    }
    if (skipped || noGt) continue;
    const gt = html.indexOf('>', lt + 1);
    if (gt === -1) {
      noGt = true;
      continue;
    }
    if (gt === lt + 1) continue; // "<>" is text
    out.push(html.slice(textFrom, lt));
    const tag = gt - lt < 24 ? html.slice(lt, gt + 1) : '';
    if (tag && (BR.test(tag) || CLOSERS.test(tag))) out.push('\n');
    i = textFrom = gt + 1;
  }
  out.push(html.slice(textFrom));
  const text = out
    .join('')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d{1,7});/g, (m, d: string) => (Number(d) <= 0x10ffff ? String.fromCodePoint(Number(d)) : m))
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => (parseInt(h, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(h, 16)) : m))
    .replace(/&amp;/g, '&');
  // Trailing blanks before a newline, line by line (a single regex over a long run of blanks is quadratic).
  const lines = text.split('\n');
  for (let k = 0; k < lines.length - 1; k++) {
    let e = lines[k]!.length;
    while (e > 0 && (lines[k]![e - 1] === ' ' || lines[k]![e - 1] === '\t')) e--;
    if (e !== lines[k]!.length) lines[k] = lines[k]!.slice(0, e);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
