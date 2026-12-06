import { renderBodyPdf } from './body-pdf.js';
import { bodyText, enclosedMessages, htmlToText, parseMime, splitMessage, toBinary, type MimePart } from './mime.js';
import { unwrapOriginal } from './unwrap.js';

/**
 * MUT-1143 (epic MUT-1067): what a person opens from "Original email" on a receipt that came by email.
 *
 * It is never the .eml and never HTML. The kept .eml is read on the server and drawn as a text-only PDF: the original's
 * subject, its sender and date (when known), then its body flattened to text (mime.htmlToText). Nothing in the message
 * is fetched, followed or run: no remote image, no link, no script, no style. The client only opens a signed PDF URL,
 * so there is nothing to sanitise or sandbox on the portal or the phone.
 */

/** Where the rendered view is cached, beside the kept .eml (purged with the profile's prefix). */
export const inboundViewKey = (organizationId: string, id: string): string => `org/${organizationId}/inbound-emails/${id}.view.pdf`;

export interface OriginalEmailView {
  subject: string | null;
  /** "sender · date", whichever are known; null when neither is. */
  byline: string | null;
  text: string;
}

const bylineOf = (from: string | null, date: Date | null): string | null => {
  const parts = [from?.trim() || null, date ? date.toISOString().slice(0, 10) : null].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
};

/** The body of the original: the enclosed message's when the email is a forward-as-attachment, else the email's own. */
function bodyOf(root: MimePart): string {
  const holder = enclosedMessages(root).length > 0 ? findEnclosedRoot(root) : root;
  return (bodyText(holder, 'plain') ?? htmlToText(bodyText(holder, 'html') ?? '')).trim();
}

function findEnclosedRoot(root: MimePart): MimePart {
  const walk = (p: MimePart): MimePart | null => {
    if (p.message) return p.message.root;
    for (const c of p.children) {
      const found = walk(c);
      if (found) return found;
    }
    return null;
  };
  return walk(root) ?? root;
}

export function originalEmailViewOf(raw: Buffer): OriginalEmailView {
  const msg = splitMessage(toBinary(raw));
  const root = parseMime(msg);
  const original = unwrapOriginal(msg, root);
  return { subject: original.subject, byline: bylineOf(original.from, original.date), text: bodyOf(root) };
}

export async function renderOriginalEmailPdf(raw: Buffer, render: (subject: string | null, text: string) => Promise<Buffer> = renderBodyPdf): Promise<Buffer> {
  const view = originalEmailViewOf(raw);
  return render(view.subject, view.byline ? `${view.byline}\n\n${view.text}` : view.text);
}
