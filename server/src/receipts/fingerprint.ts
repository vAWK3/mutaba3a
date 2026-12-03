import { createHash } from 'node:crypto';
import type { ApprovedReceiptFields, ExpenseReceiptRecord, LedgerStore, ReceiptSuggestion, SuggestedField } from '../repositories/ports.js';

/**
 * MUT-1078 (epic MUT-1067): sender and layout fingerprints. The same shop sends the same layout every month, so what the
 * person approved last time fills the next receipt's still-empty fields. A fingerprint is (profile, sender domain,
 * layout hash); it lives on the receipt (`fingerprintDomain`, `layoutHash`) and is "recorded" by the approval itself:
 * the lookup reads the profile's latest approved, live receipt with the same pair, so a deleted or moved receipt
 * offers nothing, and nothing crosses profiles (the query is scoped by organization). Never logged, never on the wire.
 */

/** The domain every uploaded file (not an email) is filed under. */
export const UPLOAD_DOMAIN = 'upload';
const LAYOUT_LINES = 6;
const MIN_LAYOUT_LINES = 3;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac']);

/** The registrable domain of an address or From header ("Orders <a@mail.shein.com>" → shein.com); null when there is none. */
export function senderDomainOf(from: string | null | undefined): string | null {
  const m = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(from ?? '');
  if (!m) return null;
  const labels = m[1]!.toLowerCase().split('.');
  const keep = labels.length >= 3 && labels[labels.length - 1]!.length === 2 && SECOND_LEVEL.has(labels[labels.length - 2]!) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/** Repeated groups of up to 6 tags (item rows) collapse to one, so a longer order keeps its shop's layout. */
function collapseRepeats(tags: string[]): string[] {
  let out = tags;
  for (let len = 2; len <= 6; len += 1) {
    const next: string[] = [];
    for (let i = 0; i < out.length; ) {
      next.push(...out.slice(i, i + len));
      i += len;
      while (i + len <= out.length && out.slice(i, i + len).every((t, k) => t === next[next.length - len + k])) i += len;
    }
    out = next;
  }
  return out;
}

/** An HTML body's layout: the sequence of its tags (no text, no digits, no attributes), runs of one tag collapsed; null when it has none. */
export function layoutHashOfHtml(html: string): string | null {
  const stripped = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const tags: string[] = [];
  for (const m of stripped.matchAll(/<\s*(\/?)\s*([a-z][a-z0-9]*)/gi)) {
    const tag = `${m[1]}${m[2]!.toLowerCase()}`;
    if (tags[tags.length - 1] !== tag) tags.push(tag);
  }
  const skeleton = collapseRepeats(tags);
  return skeleton.length < MIN_LAYOUT_LINES ? null : sha256(skeleton.join(' '));
}

/** A PDF's layout: its first lines with digits and punctuation removed (the template, not the amounts); null when too little text. */
export function layoutHashOfPdfText(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.toLowerCase().replace(/[\p{N}\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l !== '')
    .slice(0, LAYOUT_LINES);
  return lines.length < MIN_LAYOUT_LINES ? null : sha256(lines.join('\n'));
}

/**
 * Fills the fields the reader left empty from the profile's last approved receipt with the same fingerprint, source
 * `fingerprint`. Never overwrites a field `read` has. Category: a vendor the profile already knows by registration
 * number keeps its own memory (MUT-1006), so the fingerprint offers none then.
 */
export async function applyFingerprint(store: LedgerStore, receipt: ExpenseReceiptRecord, read: ReceiptSuggestion, layoutHash: string | null): Promise<ReceiptSuggestion> {
  if (!layoutHash) return read;
  const domain = receipt.fingerprintDomain ?? UPLOAD_DOMAIN;
  const approved = await store.expenseReceipts.findApprovedByFingerprint(receipt.organizationId, domain, layoutHash, receipt.id);
  if (!approved) return read;
  const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'fingerprint', confidence: 1 });
  const next: ReceiptSuggestion = { ...read };
  if (!next.vendorName && approved.vendor) next.vendorName = field(approved.vendor);
  if (!next.currency && !next.unsupportedCurrency && approved.currency) next.currency = field(approved.currency);
  if (!next.categoryId && approved.categoryId) {
    const registration = receipt.suggested?.registrationNo?.value ?? read.registrationNo?.value;
    const known = registration ? await store.vendors.findByRegistration(receipt.organizationId, registration) : null;
    if (!known?.lastCategoryId) next.categoryId = field(approved.categoryId);
  }
  return next;
}

export type ApprovedFingerprint = Pick<ApprovedReceiptFields, 'vendor' | 'currency' | 'categoryId'>;
