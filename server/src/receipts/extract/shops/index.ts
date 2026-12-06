import { currencyExponent, isSupportedCurrency } from '../../../money.js';
import type { OrderRead } from '../schema-order.js';

/**
 * MUT-1074: per-shop rules for an order email's text, from real mail (Amazon, eBay). A shop is a table (its vendor
 * name, where its order total and order number are stated); one matcher reads them. Pure and conservative like
 * `readSchemaOrder`: a field the page doesn't state once and unambiguously stays empty, never guessed; two different
 * orders in one email mean `multiOrder` and nothing is read.
 */

export interface ShopRules {
  vendor: string;
  /** Captures: 1 = currency marker (may be absent), 2 = amount. Every occurrence must agree. */
  total: RegExp;
  /** Capture 1 = the order number. */
  orderRef: RegExp;
}

const SHOP_RULES: Readonly<Record<string, ShopRules>> = {
  amazon: {
    vendor: 'Amazon',
    total: /Order Total:\s*(US\s?\$|\$|USD|EUR|€)?\s*([\d,]+\.\d{2})/gi,
    orderRef: /Order\s*#\s*(\d{3}-\d{7}-\d{7})/gi,
  },
  ebay: {
    vendor: 'eBay',
    total: /Total charged to\s*x\s*-?\s*\d+\s*(US\s?\$|\$|USD|EUR|€)?\s*([\d,]+\.\d{2})/gi,
    orderRef: /Order number\s*:\s*(\d{2}-\d{5}-\d{5})/gi,
  },
};

const MARKER_CURRENCY: Readonly<Record<string, string>> = { $: 'USD', 'US$': 'USD', USD: 'USD', EUR: 'EUR', '€': 'EUR' };

const distinct = (re: RegExp, text: string): RegExpExecArray[] => {
  const seen = new Set<string>();
  const out: RegExpExecArray[] = [];
  for (const m of text.matchAll(new RegExp(re.source, re.flags))) {
    const key = `${(m[1] ?? '').replace(/\s/g, '').toUpperCase()}|${m[2] ?? m[1]}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(m);
    }
  }
  return out;
};

/** Minor units of a decimal string with two places ("1,234.50" → "123450"), only for a currency with two. */
function minorOf(amount: string, code: string): string | null {
  if (!isSupportedCurrency(code) || currencyExponent(code) !== 2) return null;
  const [whole, frac] = amount.replace(/,/g, '').split('.');
  return `${BigInt(whole ?? '0') * 100n + BigInt(frac ?? '0')}`;
}

export function readShopOrder(shop: string | null, text: string): OrderRead | null {
  const rules = shop ? SHOP_RULES[shop] : undefined;
  if (!rules) return null;
  const refs = distinct(rules.orderRef, text);
  if (refs.length > 1) return { multiOrder: true };
  const read: OrderRead = { multiOrder: false, vendor: rules.vendor };
  if (refs[0]?.[1]) read.orderRef = refs[0][1];
  const totals = distinct(rules.total, text);
  if (totals.length === 1) {
    const marker = (totals[0]?.[1] ?? '').replace(/\s/g, '').toUpperCase();
    const code = MARKER_CURRENCY[marker];
    const amount = totals[0]?.[2];
    if (code && amount) {
      read.currency = code;
      const minor = minorOf(amount, code);
      if (minor) read.totalMinor = minor;
    }
  }
  return read;
}
