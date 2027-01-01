import type { IssuedDocument, Schemas } from '../api/client';
import { validPrice } from './documentCurrency';

/**
 * MUT-2217 (epic MUT-2005, W2 Issue faster): pure rules of the price list (saved items) in the issue drawer and its page.
 * The server owns the items (MUT-2007); here: which name a document language reads, which items are priced in the
 * document's currency, and the lines a person keeps typing ("From your documents").
 */
export type SavedItem = Schemas['SavedItem'];
export type DocLanguage = 'ar' | 'en' | 'he';

/** The feature the server sends while SAVED_ITEMS is on. */
export const priceListOn = (features: readonly string[] | undefined): boolean => features?.includes('saved_items') === true;

const FALLBACK: Record<DocLanguage, readonly DocLanguage[]> = { ar: ['ar', 'he', 'en'], he: ['he', 'ar', 'en'], en: ['en', 'ar', 'he'] };

/** The name in the document's language, else the first other name (`missing`: the language it lacks). */
export function itemName(item: Pick<SavedItem, 'names'>, language: DocLanguage): { name: string; missing: DocLanguage | null } {
  const own = item.names[language];
  if (own) return { name: own, missing: null };
  const other = FALLBACK[language].map((l) => item.names[l]).find((n): n is string => Boolean(n));
  return { name: other ?? '', missing: language };
}

/** Every name of the item, for the page's row (own language first). */
export const allNames = (item: Pick<SavedItem, 'names'>, language: DocLanguage): string[] => FALLBACK[language].map((l) => item.names[l]).filter((n): n is string => Boolean(n));

export interface PickerGroups {
  sameCurrency: SavedItem[];
  otherCurrencies: SavedItem[];
}

/** Active items in the document's currency first; the rest after, in a second list (MUT-1955 Q5). */
export function groupItems(items: readonly SavedItem[], currency: string): PickerGroups {
  const live = items.filter((i) => !i.archivedAt);
  return { sameCurrency: live.filter((i) => i.currency === currency), otherCurrencies: live.filter((i) => i.currency !== currency) };
}

/**
 * What a picked item puts on the line. MUT-1955 (Basel, Q5): an item in another currency comes with its own number
 * unchanged, as a price in the document's currency; nothing is converted (its chip shows the item's own currency).
 */
export function lineFromItem(item: SavedItem, language: DocLanguage, documentIncludesVat: boolean) {
  return {
    description: itemName(item, language).name,
    kind: item.kind,
    unitPrice: item.unitPrice,
    ...(item.pricesIncludeVat !== documentIncludesVat ? { pricesIncludeVat: item.pricesIncludeVat } : {}),
    ...(item.vatExempt ? { vatExempt: true } : {}),
  };
}

export interface RecentLine {
  description: string;
  kind: 'GOODS' | 'SERVICE';
  unitPrice: string;
  currency: string;
  pricesIncludeVat: boolean;
  vatExempt: boolean;
  count: number;
}

/** Typed this many times in your documents and not yet saved: offered under the price list. */
export const RECENT_MIN = 3;
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export function recentLinesOf(docs: readonly Pick<IssuedDocument, 'docType' | 'currency' | 'lines' | 'pricesIncludeVat'>[], saved: readonly SavedItem[]): RecentLine[] {
  const counts = new Map<string, RecentLine>();
  for (const doc of docs) {
    if (doc.docType === 'CREDIT_NOTE' || doc.docType === 'DELIVERY_NOTE') continue;
    for (const line of doc.lines) {
      const description = line.description.trim();
      if (!description) continue;
      const key = `${norm(description)}|${line.unitPrice}|${doc.currency}`;
      const seen = counts.get(key);
      if (seen) seen.count += 1;
      else
        counts.set(key, {
          description,
          kind: line.kind as 'GOODS' | 'SERVICE',
          unitPrice: line.unitPrice,
          currency: doc.currency,
          pricesIncludeVat: line.pricesIncludeVat ?? doc.pricesIncludeVat,
          vatExempt: line.vatRateBasisPoints === 0,
          count: 1,
        });
    }
  }
  const has = (r: RecentLine) => saved.some((i) => !i.archivedAt && i.currency === r.currency && i.unitPrice === r.unitPrice && Object.values(i.names).some((n) => n && norm(n) === norm(r.description)));
  return [...counts.values()].filter((r) => r.count >= RECENT_MIN && !has(r)).sort((a, b) => b.count - a.count);
}

/** Types that carry the customer's own order number (the server's ORDER_REF_TYPES). */
export const ORDER_REF_TYPES = ['QUOTE', 'TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'DELIVERY_NOTE'] as const;
export const ORDER_REF_MAX = 40;
export const takesOrderRef = (docType: string): boolean => (ORDER_REF_TYPES as readonly string[]).includes(docType);

/** How many of the document's lines came from the price list, as the contract's bucket. */
export function linesFromSavedBucket(n: number): 'none' | 'one' | 'two_to_three' | 'four_plus' {
  return n <= 0 ? 'none' : n === 1 ? 'one' : n <= 3 ? 'two_to_three' : 'four_plus';
}

/** A line the person typed (not picked from the price list) that could be saved. */
export interface SaveCandidate {
  description: string;
  kind: 'GOODS' | 'SERVICE';
  unitPrice: string;
  pricesIncludeVat: boolean;
  vatExempt: boolean;
}

/** The typed lines worth offering: described, priced, not picked from the list, no duplicates among them. */
export function saveCandidates(
  lines: readonly { description: string; kind: 'GOODS' | 'SERVICE'; unitPrice: string; pricesIncludeVat?: boolean; vatExempt?: boolean }[],
  fromList: ReadonlySet<number>,
  documentIncludesVat: boolean,
  currency: string,
): SaveCandidate[] {
  const seen = new Set<string>();
  const out: SaveCandidate[] = [];
  lines.forEach((l, i) => {
    const description = l.description.trim();
    const price = l.unitPrice.trim();
    if (fromList.has(i) || !description || !validPrice(price, currency)) return;
    const key = `${description.toLocaleLowerCase()}|${price}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ description, kind: l.kind, unitPrice: price, pricesIncludeVat: l.pricesIncludeVat ?? documentIncludesVat, vatExempt: l.vatExempt ?? false });
  });
  return out;
}
