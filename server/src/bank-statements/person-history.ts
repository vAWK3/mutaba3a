import type { IsoDate } from '../dates.js';
import { suggestHistoryStart, usualCategory, type VendorCharge } from '../expenses/profile-suggestion.js';
import type { LedgerStore, VendorAliasRecord } from '../repositories/ports.js';
import { readBankText, type BankText } from '../vendors/bank-text.js';

/**
 * MUT-2768 (ADR-825): what one person's own records say about the vendor behind a line. Their aliases and only the
 * expenses they added, in the profiles handed in (those they can write to now). Nothing here is logged.
 */
export const VENDOR_HISTORY_MAX = 3_000;

export interface VendorOfLine extends BankText {
  /** The clean name when the vendor is certain (a known billing name, or the person's own name for it), else null. */
  certainName: string | null;
}

export interface PersonHistory {
  charges: readonly VendorCharge[];
  /** The line's vendor, by the person's own name for it when they gave one. */
  vendorOf(text: string | null | undefined): VendorOfLine;
  /** The category the vendor's last charges in the profile share, when it is one of `live`. */
  categoryOf(text: string, profileId: string, live: ReadonlySet<string>): string | null;
}

export function historyOf(aliases: readonly VendorAliasRecord[], charges: readonly VendorCharge[] = []): PersonHistory {
  const byKey = new Map(aliases.map((a) => [a.aliasKey, a] as const));
  const vendorOf = (text: string | null | undefined): VendorOfLine => {
    const read = readBankText(text ?? '');
    const alias = read.vendorKey ? byKey.get(read.vendorKey) : undefined;
    if (alias) return { ...read, vendorKey: alias.vendorKey, vendorName: alias.vendorName, certainName: alias.vendorName };
    return { ...read, certainName: read.known ? read.vendorName : null };
  };
  return { charges, vendorOf, categoryOf: (text, profileId, live) => {
    const categoryId = usualCategory(charges, profileId, vendorOf(text).vendorKey);
    return categoryId && live.has(categoryId) ? categoryId : null;
  } };
}

/**
 * What to remember when the person names the vendor of a bank's text: `asTyped`, their own words; else a linked
 * expense's vendor. Null: the text names no vendor to hang it on, or there is nothing new in the name.
 */
export function aliasOf(bankText: string, name: string | null | undefined, asTyped: boolean): VendorAliasRecord | null {
  const typed = name?.trim() ?? '';
  if (!typed || typed === bankText.trim()) return null;
  const from = readBankText(bankText);
  const to = readBankText(typed);
  if (!from.vendorKey || !to.vendorKey) return null;
  return { aliasKey: from.vendorKey.slice(0, 200), vendorKey: to.vendorKey.slice(0, 200), vendorName: (asTyped && !to.known ? typed : to.vendorName!).slice(0, 200) };
}

export async function loadPersonHistory(store: LedgerStore, userId: string, profileIds: readonly string[], now: Date): Promise<PersonHistory> {
  if (profileIds.length === 0) return historyOf([]);
  const [aliases, rows] = await Promise.all([
    store.vendorAliases.listOf(userId),
    store.expenses.vendorChargesBy({ userId, profileIds, since: suggestHistoryStart(now) as IsoDate, limit: VENDOR_HISTORY_MAX }),
  ]);
  const names = historyOf(aliases);
  // Keys are worked out here, so expenses saved with the bank's text count as they are.
  const keyOf = new Map<string, string>();
  const keys = (text: string | null) => {
    if (!text) return '';
    const known = keyOf.get(text);
    if (known !== undefined) return known;
    const key = names.vendorOf(text).vendorKey;
    keyOf.set(text, key);
    return key;
  };
  const charges = rows.map((r): VendorCharge => ({
    profileId: r.profileId, vendorKeys: [...new Set([keys(r.vendor), keys(r.canonicalName)])].filter(Boolean),
    date: r.occurredOn, amountMinor: r.amountMinor, currency: r.currency, categoryId: r.categoryId, cardTail: r.cardTail,
  }));
  return historyOf(aliases, charges);
}
