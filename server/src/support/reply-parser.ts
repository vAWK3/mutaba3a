import { SUPPORT_BODY_MAX } from './service.js';

/**
 * MUT-1242 (epic MUT-1238, ADR-477): the text of a person's emailed reply without the history under it and the
 * signature. Pure. Cuts at the first line that opens quoted history or a signature, in the three clients the desk's
 * people use (Gmail, Outlook, Apple Mail) in ar, en and he, then drops `>` lines. What it cannot recognise stays: a
 * reply is never emptied by a guess, only by being nothing but history.
 *
 *   - "On <date>, <name> wrote:" (Gmail, Apple Mail; the line may wrap onto the next), "في … كتب …:", "ב… כתב…:"
 *   - Outlook's header block (From/Sent, من/تم الإرسال, מאת/נשלח) and "-----Original Message-----"
 *   - "-- " and the phone clients' "Sent from my …" lines in the three languages
 */
// eslint-disable-next-line no-misleading-character-class
const BIDI_MARKS = /[‎‏‪-‮⁦-⁩؜]/g;
const plain = (line: string) => line.replace(BIDI_MARKS, '').trim();

const WROTE_END = /(wrote|écrit|كتب|كتبت|כתב|כתבה)[^\n]*:$/i;
/** Every client names the sender's address in the line; a sentence that merely says "wrote:" is not history. */
const HAS_ADDRESS = /@/;
const WROTE_START = /^(on |في |ב-|ב־|בתאריך |ביום |le )/i;
const ORIGINAL = /^-{2,}\s*(original message|forwarded message|الرسالة الأصلية|הודעה מקורית)\s*-{2,}$/i;
const SEPARATOR = /^[_]{8,}$/;
const HEADER_FROM = /^(from|من|מאת)\s*:/i;
const HEADER_SENT = /^(sent|date|تم الإرسال|التاريخ|נשלח|תאריך)\s*:/i;
const SIGNATURE = /^(--\s?$|sent from my |sent from outlook|sent from mail for|get outlook for|تم الإرسال من|נשלח מ)/i;

function startsHistory(lines: readonly string[], i: number): boolean {
  const line = plain(lines[i]!);
  if (ORIGINAL.test(line) || (WROTE_START.test(line) && HAS_ADDRESS.test(line) && WROTE_END.test(line))) return true;
  // A wrapped "On … wrote:": the start line, then the line that ends it.
  const next = plain(lines[i + 1] ?? '');
  if (WROTE_START.test(line) && HAS_ADDRESS.test(line) && next !== '' && WROTE_END.test(next) && !WROTE_END.test(line)) return true;
  if (HEADER_FROM.test(line)) return lines.slice(i + 1, i + 5).some((l) => HEADER_SENT.test(plain(l)));
  return SEPARATOR.test(line) && HEADER_FROM.test(plain(lines[i + 1] ?? ''));
}

export function stripReply(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (startsHistory(lines, i) || SIGNATURE.test(plain(line))) break;
    if (!plain(line).startsWith('>')) kept.push(line);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, SUPPORT_BODY_MAX);
}
