import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isNotAPurchase } from '../classify.js';
import { htmlToText } from '../mime.js';
import { readBody } from '../pipeline.js';

/**
 * MUT-1307: Decathlon Israel, Microsoft, Apple, Trezor and the Israeli government payments service. Fixtures are
 * synthetic (structure and wording of real mail; every name, address, number and id invented). AliExpress, Next and
 * ASOS have no sample yet, so they read nothing.
 */
const fixtureUrl = (name: string) => new URL(`./fixtures/shop-mail/${name}`, import.meta.url);
function load(name: string) {
  const meta = JSON.parse(readFileSync(fixtureUrl(`${name}.json`), 'utf8')) as { from: string; subject: string; date: string };
  const html = readFileSync(fixtureUrl(`${name}.html`), 'utf8');
  return { original: { from: meta.from, subject: meta.subject, date: new Date(meta.date) }, body: { text: htmlToText(html), html } };
}
const read = (name: string, dateOn = '2026-01-02') => {
  const { original, body } = load(name);
  return { original, body, ...readBody(original, body, dateOn) };
};

interface Case {
  name: string;
  shop: string;
  vendor: string;
  kind: string;
  total: string;
  currency: string;
  ref: string | null;
  date?: string;
  negative: string;
  negativeKind: string;
}
const CASES: Case[] = [
  { name: 'decathlon-paid-en-1', shop: 'decathlon', vendor: 'Decathlon', kind: 'payment', total: '25500', currency: 'ILS', ref: '10001', negative: 'decathlon-shipped-en-1', negativeKind: 'shipping' },
  { name: 'microsoft-invoice-en-1', shop: 'microsoft', vendor: 'Microsoft', kind: 'order', total: '2626', currency: 'USD', ref: 'G100000001', negative: 'microsoft-cancelled-en-1', negativeKind: 'cancellation' },
  { name: 'apple-invoice-en-1', shop: 'apple', vendor: 'Apple', kind: 'order', total: '9900', currency: 'USD', ref: 'MA00000001', negative: 'apple-shipped-en-1', negativeKind: 'shipping' },
  { name: 'trezor-paid-en-1', shop: 'trezor', vendor: 'Trezor', kind: 'payment', total: '5878', currency: 'USD', ref: '1000000001', negative: 'trezor-shipped-en-1', negativeKind: 'shipping' },
  { name: 'govpay-he-1', shop: 'govpay', vendor: 'שרות התשלומים הממשלתי', kind: 'payment', total: '3600', currency: 'ILS', ref: '100000001', negative: 'govpay-cancelled-he-1', negativeKind: 'cancellation' },
  { name: 'alibaba-completed-en-1', shop: 'alibaba', vendor: 'Alibaba', kind: 'order', total: '29100', currency: 'USD', ref: '100000000000000001', date: '2026-07-31', negative: 'alibaba-shipped-en-1', negativeKind: 'shipping' },
  { name: 'netaqe-renewal-en-1', shop: 'netaqe', vendor: 'Netaqe', kind: 'other', total: '4500', currency: 'USD', ref: null, negative: 'netaqe-expiring-en-1', negativeKind: 'cancellation' },
];

describe.each(CASES)('$shop', (c) => {
  const r = read(c.name, '2026-01-02');

  it('is classified from its sender and subject', () => {
    expect(r.classification).toEqual({ shop: c.shop, kind: c.kind });
    expect(isNotAPurchase(r.classification)).toBe(false);
  });

  it('reads vendor, total, currency, order number and the email date', () => {
    expect(r.suggested?.vendorName?.value).toBe(c.vendor);
    expect(r.suggested?.totalMinor).toEqual({ value: c.total, source: 'rules', confidence: 0.9 });
    expect(r.suggested?.currency?.value).toBe(c.currency);
    expect(r.suggested?.documentNumber?.value).toBe(c.ref ?? undefined);
    expect(r.suggested?.date?.value).toBe(c.date ?? '2026-01-02');
    if (c.ref) expect(r.orderRefHash).toMatch(/^[0-9a-f]{64}$/);
    else expect(r.orderRefHash).toBeNull();
  });

  it('the same order again hashes the same', () => {
    expect(read(c.name, '2026-02-03').orderRefHash).toBe(r.orderRefHash);
  });

  it('reads nothing from the same words sent by another domain', () => {
    const spoof = readBody({ ...r.original, from: 'Shop <orders@not-the-shop.example>' }, r.body, '2026-01-02');
    expect(spoof.classification.shop).toBe('other');
    expect(spoof.suggested).toBeNull();
    expect(spoof.orderRefHash).toBeNull();
  });

  it('leaves the total empty when the page states none', () => {
    const noTotal = r.body.text.replace(/Total|Renewal Price:|Amount:|סה"כ שולם|For a total of/g, 'X');
    expect(readBody(r.original, { text: noTotal, html: null }, '2026-01-02').suggested?.totalMinor).toBeUndefined();
  });

  it('leaves the total empty when the page states two different ones', () => {
    const two = `${r.body.text}\nTotal price: $1.00\nAmount: $2.00 USD\nסה"כ שולם : 3.00 ₪\nTotal 4 ₪\nFor a total of $ 5.00\nTotal USD 6.00\nRenewal Price: $7.00 USD`;
    const read2 = readBody(r.original, { text: two, html: null }, '2026-01-02');
    expect(read2.suggested?.totalMinor).toBeUndefined();
  });

  it('a shipping or cancellation update files nothing and states no total', () => {
    const n = read(c.negative);
    expect(n.classification).toEqual({ shop: c.shop, kind: c.negativeKind });
    expect(isNotAPurchase(n.classification)).toBe(true);
  });

  it('a refund keeps its amount empty', () => {
    const refund = readBody({ ...r.original, subject: 'Your refund' }, r.body, '2026-01-02');
    expect(refund.classification.kind).toBe('refund');
    expect(refund.suggested?.totalMinor).toBeUndefined();
  });
});

describe('Trezor order awaiting payment', () => {
  it('is not a purchase: nothing is filed, the payment confirmation is the receipt', () => {
    const n = read('trezor-awaiting-en-1');
    expect(n.classification).toEqual({ shop: 'trezor', kind: 'awaiting_payment' });
    expect(isNotAPurchase(n.classification)).toBe(true);
  });
});

describe('Decathlon totals', () => {
  it('reads the Total line, not "Total products"', () => {
    const { original, body } = load('decathlon-paid-en-1');
    const text = body.text.replace(/Total\s*\n?\s*255 ₪\s*$/m, 'Total\n300 ₪');
    const r = readBody(original, { text, html: null }, '2026-01-02');
    expect(r.suggested?.totalMinor?.value).toBe('30000');
  });
});

describe('unknown shops, and shops with no sample yet', () => {
  it.each(['Shop <orders@aliexpress.com>', 'Next <orders@next.co.uk>', 'ASOS <orders@asos.com>', 'Other <a@unknown-shop.example>'])('%s reads nothing', (from) => {
    const { original, body } = load('decathlon-paid-en-1');
    const r = readBody({ ...original, from }, body, '2026-01-02');
    expect(r.suggested).toBeNull();
    expect(r.orderRefHash).toBeNull();
  });
});
