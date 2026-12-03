import { bodyText, enclosedMessages, headerText, htmlToText, type Message, type MimePart } from './mime.js';

/**
 * MUT-1073 (plan "Unwrap"): the original email behind a forward: its Date (the receipt's `receivedOn`) and Subject
 * (the arrivals row). From a message/rfc822 attachment's own headers when there is one, else from the forward block
 * Gmail, Outlook or Apple Mail write into the body, with their en, ar and he labels. The original From is read too,
 * for MUT-1074's shop detection; it is never logged or stored by this ticket.
 *
 * Falls back to the forward's own Date and Subject (prefixes removed). A date that doesn't parse is null, never a guess.
 */

export interface Original {
  from: string | null;
  subject: string | null;
  date: Date | null;
}

/** The forward-block markers, any language. */
const BLOCK_MARKERS = [
  /-{5,}\s*Forwarded message\s*-{5,}/i,
  /-{5,}\s*الرسالة (?:المُعاد|المعاد) توجيهها\s*-{5,}/,
  /-{5,}\s*הודעה שהועברה\s*-{5,}/,
  /Begin forwarded message:/i,
  /بداية الرسالة (?:المُعاد|المعاد) توجيهها:?/,
  /תחילת הודעה שהועברה:?/,
  /-{3,}\s*Original Message\s*-{3,}/i,
  /-{3,}\s*الرسالة الأصلية\s*-{3,}/,
  /-{3,}\s*הודעה מקורית\s*-{3,}/,
  /^_{10,}\s*$/m, // Outlook's rule line above "From: … Sent: …"
];

const LABELS: Record<'from' | 'date' | 'subject', readonly string[]> = {
  from: ['from', 'من', 'مِن', 'מאת', 'מאת:'],
  date: ['date', 'sent', 'التاريخ', 'تم الإرسال', 'أُرسلت', 'أرسلت', 'تاريخ', 'תאריך', 'נשלח', 'נשלחה'],
  subject: ['subject', 'الموضوع', 'موضوع', 'נושא'],
};

function labelOf(line: string): { field: keyof typeof LABELS; value: string } | null {
  // "Label: value", tolerant of bidi marks and bold markers Outlook's plain text leaves ("*From:*").
  const clean = line.replace(/[‎‏‪-‮⁦-⁩*]/g, '').trim();
  const m = /^([^:：]{1,24})[:：]\s*(.*)$/.exec(clean);
  if (!m) return null;
  const label = m[1]!.trim().toLowerCase();
  for (const field of Object.keys(LABELS) as (keyof typeof LABELS)[]) if (LABELS[field].includes(label)) return { field, value: m[2]!.trim() };
  return null;
}

/** "Mon, Nov 30, 2026 at 10:12 AM", "November 30, 2026 at 10:12:00 GMT+2", RFC 5322, ISO. Null when it doesn't parse. */
export function parseLooseDate(text: string | null): Date | null {
  if (!text) return null;
  const cleaned = text
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+at\s+/i, ' ')
    .replace(/\s*\(.*?\)\s*$/, '')
    .replace(/GMT([+-]\d{1,2})(?::?(\d{2}))?$/, (_, h: string, mm: string | undefined) => `GMT${h.startsWith('-') ? '-' : '+'}${h.replace(/[+-]/, '').padStart(2, '0')}${mm ?? '00'}`)
    .trim();
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

const FORWARD_PREFIX = /^\s*((fwd?|fw|tr|rv|wg|إعادة توجيه|اعادة توجيه|הועבר|הועברה)\s*:\s*)+/i;

export function stripForwardPrefix(subject: string): string {
  return subject.replace(FORWARD_PREFIX, '').trim();
}

/** The forward block's fields, from the first marker (or, for Outlook, the first From/Sent pair) on. */
export function readForwardBlock(text: string): Partial<Record<keyof typeof LABELS, string>> | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let start = lines.findIndex((l) => BLOCK_MARKERS.some((re) => re.test(l)));
  if (start === -1) {
    // Outlook without a rule line: the first "From:" directly followed (within 3 lines) by a date label.
    start = lines.findIndex((l, i) => labelOf(l)?.field === 'from' && lines.slice(i + 1, i + 4).some((n) => labelOf(n)?.field === 'date'));
    if (start === -1) return null;
    start -= 1;
  }
  const out: Partial<Record<keyof typeof LABELS, string>> = {};
  let seen = 0;
  for (const line of lines.slice(start + 1, start + 14)) {
    if (line.trim() === '' && seen > 0) break;
    const l = labelOf(line);
    if (!l) continue;
    seen += 1;
    out[l.field] ??= l.value;
  }
  return seen > 0 ? out : null;
}

export function unwrapOriginal(msg: Message, root: MimePart): Original {
  const enclosed = enclosedMessages(root)[0];
  if (enclosed) {
    return { from: headerText(enclosed, 'from'), subject: headerText(enclosed, 'subject'), date: parseLooseDate(headerText(enclosed, 'date')) };
  }
  const plain = bodyText(root, 'plain') ?? htmlToText(bodyText(root, 'html') ?? '');
  const block = readForwardBlock(plain);
  const ownSubject = headerText(msg, 'subject');
  return {
    from: block?.from ?? null,
    subject: block?.subject ?? (ownSubject ? stripForwardPrefix(ownSubject) : null),
    date: parseLooseDate(block?.date ?? null) ?? parseLooseDate(headerText(msg, 'date')),
  };
}

/** What the arrivals row shows: at most 80 characters, one line. */
export function arrivalSubject(subject: string | null): string | null {
  if (!subject) return null;
  const line = subject.replace(/\s+/g, ' ').trim();
  if (line === '') return null;
  return [...line].length > 80 ? `${[...line].slice(0, 79).join('')}…` : line;
}
