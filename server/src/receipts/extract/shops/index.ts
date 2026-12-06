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
  /** Captures: 1 = currency marker before the amount (may be absent), 2 = amount, 3 = marker after it (may be absent). Every occurrence must agree. */
  total: RegExp;
  /** The currency when the page carries no marker the table knows (a shop that sells in one currency). */
  currency?: string;
  /** Capture 1 = the order date (YYYY-MM-DD), for a shop whose mail comes after the order (the email's own date is wrong then). */
  date?: RegExp;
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
  // MUT-1307, from real mail (Decathlon Israel, Microsoft, Apple, Trezor, the government payments service).
  decathlon: {
    vendor: 'Decathlon',
    currency: 'ILS',
    // The "Total" line, never "Total products".
    total: /\bTotal\s+()(\d[\d,]*(?:\.\d{1,2})?)\s*(₪)/gi,
    orderRef: /Order number\s*:\s*(\d{4,})/gi,
  },
  microsoft: {
    vendor: 'Microsoft',
    total: /\bAmount:\s*(US\s?\$|\$|€)?\s*([\d,]+\.\d{2})\s*(USD|EUR)?/gi,
    orderRef: /Invoice number:\s*(G\d{6,})/gi,
  },
  apple: {
    vendor: 'Apple',
    total: /For a total of\s*\**\s*(US\s?\$|\$|€)\s*([\d,]+\.\d{2})()/gi,
    orderRef: /\b(M[A-Z]\d{8})\b/g,
  },
  trezor: {
    vendor: 'Trezor',
    total: /Total price:\s*(US\s?\$|\$|€)?\s*([\d,]+\.\d{2})\s*(USD|EUR)?/gi,
    orderRef: /Order\s*#\s*(\d{6,})/gi,
  },
  govpay: {
    vendor: 'שרות התשלומים הממשלתי',
    currency: 'ILS',
    total: /סה"כ שולם\s*:\s*()([\d,]+(?:\.\d{1,2})?)\s*(₪)/g,
    orderRef: /מספר אישור תשלום\s*:\s*(\d{6,})/g,
  },
  alibaba: {
    vendor: 'Alibaba',
    total: /\bTotal\s+(USD|EUR)\s*([\d,]+\.\d{2})/gi,
    orderRef: /order number\s+(\d{12,})/gi,
    date: /Order date\s*(\d{4}-\d{2}-\d{2})/gi,
  },
  netaqe: {
    vendor: 'Netaqe',
    total: /Renewal Price:\s*(US\s?\$|\$|€)?\s*([\d,]+\.\d{2})\s*(USD|EUR)?/gi,
    // A renewal states no order number.
    orderRef: /(?!)/g,
  },
};

const MARKER_CURRENCY: Readonly<Record<string, string>> = { $: 'USD', 'US$': 'USD', USD: 'USD', EUR: 'EUR', '€': 'EUR', '₪': 'ILS', ILS: 'ILS' };

const distinct = (re: RegExp, text: string): RegExpExecArray[] => {
  const seen = new Set<string>();
  const out: RegExpExecArray[] = [];
  for (const m of text.matchAll(new RegExp(re.source, re.flags))) {
    const key = `${((m[1] || m[3]) ?? '').replace(/\s/g, '').toUpperCase()}|${m[2] ?? m[1]}`;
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
  return `${BigInt(whole ?? '0') * 100n + BigInt((frac ?? '').padEnd(2, '0'))}`;
}

export function readShopOrder(shop: string | null, text: string): OrderRead | null {
  const rules = shop ? SHOP_RULES[shop] : undefined;
  if (!rules) return null;
  const refs = distinct(rules.orderRef, text);
  if (refs.length > 1) return { multiOrder: true };
  const read: OrderRead = { multiOrder: false, vendor: rules.vendor };
  if (refs[0]?.[1]) read.orderRef = refs[0][1];
  const dates = rules.date ? distinct(rules.date, text) : [];
  if (dates.length === 1 && dates[0]?.[1]) read.date = dates[0][1];
  const totals = distinct(rules.total, text);
  if (totals.length === 1) {
    const marker = ((totals[0]?.[1] || totals[0]?.[3]) ?? '').replace(/\s/g, '').toUpperCase();
    const code = MARKER_CURRENCY[marker] ?? (marker === '' ? rules.currency : undefined);
    const amount = totals[0]?.[2];
    if (code && amount) {
      read.currency = code;
      const minor = minorOf(amount, code);
      if (minor) read.totalMinor = minor;
    }
  }
  return read;
}
