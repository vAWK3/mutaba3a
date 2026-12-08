import { currencyExponent, isSupportedCurrency } from '../../money.js';

/**
 * MUT-1074 (AC10): schema.org `Order` markup in an email's HTML (JSON-LD), read before any shop rule. Pure and
 * conservative: a field the markup doesn't state stays empty, never guessed; two different orders in one email mean
 * `multiOrder` and nothing is read from them.
 */

export interface OrderRead {
  /** Minor units, a decimal string; only for a supported currency. */
  totalMinor?: string;
  currency?: string;
  /** The code of a currency MTB3A doesn't take. */
  unsupportedCurrency?: string;
  /** YYYY-MM-DD. */
  date?: string;
  vendor?: string;
  orderRef?: string;
  multiOrder: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function typesOf(node: Json): string[] {
  const t = node['@type'];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string').map((x) => x.replace(/^.*[/#]/, ''));
}

function walk(value: unknown, out: Json[]): void {
  if (Array.isArray(value)) {
    for (const v of value) walk(v, out);
  } else if (isObject(value)) {
    if (typesOf(value).includes('Order')) out.push(value);
    walk(value['@graph'], out);
  }
}

function blocks(html: string): unknown[] {
  const found: unknown[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try {
      found.push(JSON.parse(m[1]!.trim()));
    } catch {
      // Markup that isn't JSON is not read.
    }
  }
  return found;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : typeof v === 'number' ? String(v) : undefined);

function nameOf(v: unknown): string | undefined {
  return isObject(v) ? text(v['name']) : text(v);
}

function minorOf(price: string, exponent: number): string | undefined {
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(price.replace(/,/g, ''));
  if (!m) return undefined;
  const frac = (m[2] ?? '').padEnd(exponent, '0');
  if (frac.length > exponent && /[1-9]/.test(frac.slice(exponent))) return undefined;
  return (BigInt(m[1]!) * 10n ** BigInt(exponent) + BigInt(frac.slice(0, exponent) || '0')).toString();
}

function dayOf(v: unknown): string | undefined {
  const s = text(v);
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})/.exec(s) : null;
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

export function readSchemaOrder(html: string): OrderRead | null {
  const orders: Json[] = [];
  for (const b of blocks(html)) walk(b, orders);
  if (orders.length === 0) return null;
  const refs = new Set(orders.map((o) => text(o['orderNumber'])).filter((r): r is string => r !== undefined));
  // Two orders, or one markup block per order without numbers to tell them apart: never read, never guessed.
  if (refs.size > 1 || (orders.length > 1 && refs.size === 0)) return { multiOrder: true };
  const order = orders[0]!;
  const due = isObject(order['totalPaymentDue']) ? order['totalPaymentDue'] : null;
  const price = text(due?.['price'] ?? order['price']);
  const code = text(due?.['priceCurrency'] ?? order['priceCurrency'])?.toUpperCase();
  const read: OrderRead = { multiOrder: false };
  const orderRef = text(order['orderNumber']);
  if (orderRef) read.orderRef = orderRef;
  const date = dayOf(order['orderDate']);
  if (date) read.date = date;
  const vendor = nameOf(order['seller']) ?? nameOf(order['merchant']);
  if (vendor) read.vendor = vendor;
  if (code && /^[A-Z]{3}$/.test(code)) {
    if (isSupportedCurrency(code)) {
      read.currency = code;
      const minor = price ? minorOf(price, currencyExponent(code)) : undefined;
      if (minor) read.totalMinor = minor;
    } else read.unsupportedCurrency = code;
  }
  return read;
}
