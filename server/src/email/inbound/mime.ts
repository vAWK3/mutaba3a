/**
 * MUT-1073 (epic MUT-1067, spike MUT-1068): a small MIME reader for inbound mail, dependency-free (node:buffer only).
 *
 * The message is held as a latin1 ("binary") string: one char per byte, so the DKIM body hash and header
 * canonicalisation in auth.ts see the exact bytes that were signed, and attachments decode back to the same bytes.
 * Text is turned into Unicode only where a person's words are read (subjects, filenames, the body text), by charset.
 *
 * Production plan (plan.md) named mailparser + mailauth; neither is installed in server/ yet, so this ports the spike's
 * prototype instead (deviation noted on MUT-1073). It reads what the intake needs and refuses the rest: headers in
 * order with their raw form, multipart trees (bounded depth and part count), base64 / quoted-printable / 7bit / 8bit
 * bodies, RFC 2047 encoded words, RFC 2231 parameters, and message/rfc822 parts (a forward as attachment).
 */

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
}

/** Bounds against a hostile tree: deeper or wider than any real mail client builds. */
export const MAX_MIME_DEPTH = 8;
export const MAX_MIME_PARTS = 200;

export function toBinary(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
}

export function splitMessage(raw: string): Message {
  const s = raw.replace(/\r?\n/g, '\r\n');
  const idx = s.indexOf('\r\n\r\n');
  const head = idx === -1 ? s : s.slice(0, idx + 2);
  const body = idx === -1 ? '' : s.slice(idx + 4);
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

function decodeQ(text: string): string {
  return text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** RFC 2047: `=?charset?B|Q?text?=`; whitespace between two encoded words is dropped. */
export function decodeWords(value: string): string {
  const joined = value.replace(/(\?=)\s+(=\?)/g, '$1$2');
  return joined.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset: string, enc: string, text: string) => {
    const binary = enc.toUpperCase() === 'B' ? Buffer.from(text, 'base64').toString('latin1') : decodeQ(text);
    return decodeCharset(binary, charset.split('*')[0]);
  });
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

/** `type/sub; a=b; c="d"` with RFC 2231 continuations (`name*0*=`, `name*1=`) and charsets (`name*=utf-8''…`). */
export function parseHeaderValue(raw: string): HeaderValue {
  const text = unfold(raw);
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"' && text[i - 1] !== '\\') quoted = !quoted;
    if (ch === ';' && !quoted) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  const value = (parts.shift() ?? '').trim().toLowerCase();
  const plain: Record<string, string> = {};
  const continued: Record<string, { index: number; text: string; encoded: boolean }[]> = {};
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq === -1) continue;
    const name = p.slice(0, eq).trim().toLowerCase();
    let v = p.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\(.)/g, '$1');
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(name);
    if (m) {
      (continued[m[1]!] ??= []).push({ index: Number(m[2] ?? 0), text: v, encoded: Boolean(m[3]) || m[2] === undefined });
    } else {
      plain[name] = v;
    }
  }
  for (const [name, pieces] of Object.entries(continued)) {
    pieces.sort((a, b) => a.index - b.index);
    let charset: string | undefined;
    let binary = '';
    pieces.forEach((piece, i) => {
      let t = piece.text;
      if (piece.encoded) {
        if (i === 0) {
          const q = /^([^']*)'[^']*'(.*)$/.exec(t);
          if (q) {
            charset = q[1] || undefined;
            t = q[2]!;
          }
        }
        t = t.replace(/%([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
      }
      binary += t;
    });
    plain[name] = decodeCharset(binary, charset);
  }
  return { value, params: plain };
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

/** HTML to plain lines, for the forward-block reader and the interim body render. Never used to show HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
