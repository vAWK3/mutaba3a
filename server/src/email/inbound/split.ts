import crypto from 'node:crypto';
import { MAX_ATTACHMENT_BYTES } from '../../attachments/rules.js';
import { htmlAttachmentText, isHtmlAttachment, readsAsReceipt } from './html-attachment.js';
import { bodyText, decodeBytes, htmlToText, leafParts, type MimePart } from './mime.js';

/**
 * MUT-1073 (plan "Split", spike §5): which parts of an email become receipts.
 *
 *   - PDF, JPEG or PNG, by the file's own first bytes (a declared type that lies is ignored), at least 2 KB.
 *   - Signature logos are skipped: any image under 20 KB, and an inline image the HTML body shows by cid under 100 KB
 *     (a pasted receipt photo is bigger; a logo isn't).
 *   - A signature or banner image of any size is not a receipt (2026-12-06): an inline image the HTML body shows by cid is
 *     skipped when the email has a real attachment (a PDF, or an image attached as a file), and when the body has
 *     real text of its own (BODY_TEXT_CHARS or more: the mail is text with a picture in it, so the body is the receipt).
 *     Only under a short note does a big inline image count (a receipt photo pasted into the body).
 *   - With `html` (receipts@ only, ADR-783, MUT-2593): a page attached as .htm/.html whose text has figures in it. Exchange's own
 *     ATT00001.htm parts are skipped.
 *   - Each at most 10 MB (the upload cap; counted `tooLarge`), at most 10 per email (the rest counted `ignored`).
 *   - Parts inside a forwarded-as-attachment message (message/rfc822) count like the outer ones.
 *   - The same bytes twice in one email file once.
 */

export const MIN_RECEIPT_BYTES = 2 * 1024;
export const SMALL_IMAGE_BYTES = 20 * 1024;
export const INLINE_LOGO_BYTES = 100 * 1024;
export const MAX_RECEIPTS_PER_EMAIL = 10;
/** Body text at least this long makes a cid-shown image decoration, not the receipt. */
export const BODY_TEXT_CHARS = 300;

export type ReceiptMime = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface ReceiptCandidate {
  filename: string;
  mimeType: ReceiptMime;
  bytes: Buffer;
  /** SHA-256 hex of `bytes` (MUT-1092's contentSha256). */
  sha256: string;
}

/** A receipt attached as an HTML page, read as text; the caller draws it as a PDF. */
export interface HtmlReceipt {
  /** Its name as a PDF. */
  filename: string;
  text: string;
  /** SHA-256 hex of the page as attached: a drawn PDF differs each time, the page doesn't. */
  sha256: string;
}

export interface SplitResult {
  receipts: ReceiptCandidate[];
  /** Always empty unless `html` was asked for. */
  pages: HtmlReceipt[];
  /** Attachments of another kind, logos, and those past the per-email cap. */
  ignored: number;
  /** Over 10 MB. */
  tooLarge: number;
  /** Every attachment-like part seen (for the outcome log line). */
  attachments: number;
}

/** The file's type by its magic bytes, or null when it is none of the three. */
export function sniffReceiptMime(bytes: Uint8Array): ReceiptMime | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return 'application/pdf';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  return null;
}

const EXTENSION: Record<ReceiptMime, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** A filename safe to store and show: no path, no control characters, at most 120 characters, the right extension. */
export function safeFilename(name: string | null, mime: ReceiptMime, index: number): string {
  // eslint-disable-next-line no-control-regex
  const base = (name ?? '').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const ext = EXTENSION[mime];
  const stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 110) || `receipt-${index + 1}`;
  return `${stem}.${ext}`;
}

function isBodyPart(p: MimePart): boolean {
  return (p.contentType === 'text/plain' || p.contentType === 'text/html') && p.disposition !== 'attachment' && !p.filename;
}

function cidsShownIn(html: string | null): Set<string> {
  const out = new Set<string>();
  if (!html) return out;
  for (const m of html.matchAll(/cid:([^"'\s)>]+)/gi)) out.add(decodeURIComponent(m[1]!).toLowerCase());
  return out;
}

type Candidate = {
  part: MimePart;
  bytes: Buffer;
  /** An image the HTML body shows by cid (a signature, a banner, or a pasted photo). */
  shownInBody: boolean;
} & ({ mime: ReceiptMime; text?: undefined } | { mime?: undefined; /** An HTML page's words. */ text: string });

export function splitReceipts(root: MimePart, options: { html?: boolean } = {}): SplitResult {
  const shown = cidsShownIn(bodyText(root, 'html'));
  const result: SplitResult = { receipts: [], pages: [], ignored: 0, tooLarge: 0, attachments: 0 };
  const candidates: Candidate[] = [];
  for (const part of leafParts(root)) {
    if (isBodyPart(part)) continue;
    result.attachments += 1;
    const bytes = decodeBytes(part);
    const mime = sniffReceiptMime(bytes);
    const page = mime === null && options.html === true && isHtmlAttachment(part);
    if (!mime && !page) {
      result.ignored += 1;
      continue;
    }
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      result.tooLarge += 1;
      continue;
    }
    if (!mime) {
      const text = htmlAttachmentText(bytes, part.params.charset);
      if (readsAsReceipt(text)) candidates.push({ part, bytes, text, shownInBody: false });
      else result.ignored += 1;
      continue;
    }
    const image = mime !== 'application/pdf';
    const shownInBody = image && part.contentId !== null && shown.has(part.contentId) && part.disposition !== 'attachment';
    if (bytes.length < MIN_RECEIPT_BYTES || (image && bytes.length < SMALL_IMAGE_BYTES) || (shownInBody && bytes.length < INLINE_LOGO_BYTES)) {
      result.ignored += 1;
      continue;
    }
    candidates.push({ part, mime, bytes, shownInBody });
  }
  // A picture the body shows is decoration when a real attachment is there, or when the body has text of its own.
  const hasRealAttachment = candidates.some((c) => !c.shownInBody);
  const decoration = hasRealAttachment || bodyTextLength(root) >= BODY_TEXT_CHARS;
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const { part, bytes, shownInBody } = candidate;
    if (shownInBody && decoration) {
      result.ignored += 1;
      continue;
    }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (seen.has(sha256)) continue;
    seen.add(sha256);
    const taken = result.receipts.length + result.pages.length;
    if (taken >= MAX_RECEIPTS_PER_EMAIL) {
      result.ignored += 1;
      continue;
    }
    if (candidate.text !== undefined) result.pages.push({ filename: safeFilename(part.filename, 'application/pdf', taken), text: candidate.text, sha256 });
    else result.receipts.push({ filename: safeFilename(part.filename, candidate.mime, taken), mimeType: candidate.mime, bytes, sha256 });
  }
  return result;
}

function bodyTextLength(root: MimePart): number {
  return (bodyText(root, 'plain') ?? htmlToText(bodyText(root, 'html') ?? '')).trim().length;
}
