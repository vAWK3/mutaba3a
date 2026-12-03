import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { GmailConfirmationRecord, ReceiptEmailSenderRecord } from '../repositories/ports.js';

/**
 * MUT-1088 (epic MUT-1067, spike MUT-1068 §4.5): Gmail's forwarding confirmation, kept for the person who asked.
 *
 * Gmail mails its "confirm forwarding" request to receipts@mtb3a.com. When the requester is a verified sender, the
 * code and the link are sealed (AES-256-GCM through TokenBox, its own HKDF context) and kept 7 days, Google's own
 * window; GET /v1/receipt-email lists them to their owner only, and one notice (no link, no code) goes to the account
 * email. The server never opens the link: the person confirms it themselves.
 *
 * The key is derived from the session pepper under its own context: rotating the pepper only hides confirmations
 * still waiting (they open to null and are skipped), which costs a person a new request in Gmail, nothing more.
 */

/** Google keeps a forwarding request open about a week; we keep the link no longer. */
export const GMAIL_CONFIRMATION_TTL_MS = 7 * 24 * 3_600_000;

export const GMAIL_CONFIRMATION_CONTEXT = 'mutaba3a/receipt-email-gmail-confirmation/v1';

export interface GmailConfirmationSecret {
  code: string;
  url: string;
}

export class GmailConfirmationBox {
  private readonly box: TokenBox;

  constructor(secret: string) {
    this.box = new TokenBox(secret, GMAIL_CONFIRMATION_CONTEXT);
  }

  seal(secret: GmailConfirmationSecret): string {
    return this.box.seal(JSON.stringify({ code: secret.code, url: secret.url }));
  }

  /** Null for anything this key didn't seal, or that doesn't hold a code and a link. */
  open(sealed: string): GmailConfirmationSecret | null {
    const plain = this.box.open(sealed);
    if (plain === null) return null;
    try {
      const v = JSON.parse(plain) as Partial<GmailConfirmationSecret>;
      return typeof v.code === 'string' && typeof v.url === 'string' ? { code: v.code, url: v.url } : null;
    } catch {
      return null;
    }
  }
}

export interface GmailConfirmationView {
  id: string;
  email: string;
  code: string;
  url: string;
  expiresAt: string;
}

/**
 * What GET /v1/receipt-email shows: the caller's confirmations whose sender is still one of `senders` and verified,
 * newest first, one per address (Gmail's newest request is the one that works). A row that no longer opens is skipped.
 */
export function gmailConfirmationViews(rows: readonly GmailConfirmationRecord[], senders: readonly ReceiptEmailSenderRecord[], box: GmailConfirmationBox): GmailConfirmationView[] {
  const byId = new Map(senders.filter((s) => s.status === 'VERIFIED').map((s) => [s.id, s]));
  const seen = new Set<string>();
  const out: GmailConfirmationView[] = [];
  for (const row of rows) {
    const sender = row.senderId ? byId.get(row.senderId) : undefined;
    if (!sender || seen.has(sender.emailKey)) continue;
    const secret = box.open(row.sealed);
    if (!secret) continue;
    seen.add(sender.emailKey);
    out.push({ id: row.id, email: sender.email, code: secret.code, url: secret.url, expiresAt: row.expiresAt.toISOString() });
  }
  return out;
}
