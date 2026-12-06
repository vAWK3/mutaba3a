import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classify, isNotAPurchase } from '../classify.js';
import { htmlToText } from '../mime.js';
import { readBody } from '../pipeline.js';

/**
 * MUT-1074: per-shop rules, from real order emails (anonymised: names, addresses, card digits, order numbers, item ids
 * and links replaced; headers and layout kept). Amazon and eBay; the other shops wait for their own samples.
 */
const fixtureUrl = (name: string) => new URL(`./fixtures/shop-mail/${name}`, import.meta.url);
function load(name: string) {
  const meta = JSON.parse(readFileSync(fixtureUrl(`${name}.json`), 'utf8')) as { from: string; subject: string; date: string };
  const html = readFileSync(fixtureUrl(`${name}.html`), 'utf8');
  return { original: { from: meta.from, subject: meta.subject, date: new Date(meta.date) }, body: { text: htmlToText(html), html } };
}
const read = (name: string, dateOn?: string) => {
  const { original, body } = load(name);
  return { original, ...readBody(original, body, dateOn) };
};

describe('classify on real shop mail', () => {
  it.each([
    ['amazon-ordered-en-1', 'amazon', 'order'],
    ['ebay-ordered-en-1', 'ebay', 'order'],
    ['ebay-shipped-en-1', 'ebay', 'shipping'],
    ['ebay-shipped-en-2', 'ebay', 'shipping'],
  ])('%s is %s %s', (name, shop, kind) => {
    const { original, body } = load(name);
    expect(classify({ from: original.from, subject: original.subject, body: body.text })).toEqual({ shop, kind });
  });

  it('an eBay order update files nothing, an order confirmation does', () => {
    for (const name of ['ebay-shipped-en-1', 'ebay-shipped-en-2']) expect(isNotAPurchase(read(name).classification), name).toBe(true);
    for (const name of ['ebay-ordered-en-1', 'amazon-ordered-en-1']) expect(isNotAPurchase(read(name).classification), name).toBe(false);
  });
});

describe('Amazon order confirmation', () => {
  const r = read('amazon-ordered-en-1', '2023-12-10');

  it('reads the order total, the shop as vendor, the order number and the email date', () => {
    expect(r.suggested?.totalMinor).toEqual({ value: '6936', source: 'rules', confidence: 0.9 });
    expect(r.suggested?.currency?.value).toBe('USD');
    expect(r.suggested?.vendorName?.value).toBe('Amazon');
    expect(r.suggested?.documentNumber?.value).toBe('111-0000001-0000001');
    expect(r.suggested?.date?.value).toBe('2023-12-10');
  });

  it('hashes the order number per shop, for dedupe', () => {
    expect(r.orderRefHash).toMatch(/^[0-9a-f]{64}$/);
    expect(read('amazon-ordered-en-1').orderRefHash).toBe(r.orderRefHash);
  });

  it('reads nothing from the same words sent by a domain that is not Amazon', () => {
    const { original, body } = load('amazon-ordered-en-1');
    const spoof = readBody({ ...original, from: '"Amazon.com" <auto-confirm@notamazon.com>' }, body, '2023-12-10');
    expect(spoof.suggested).toBeNull();
    expect(spoof.orderRefHash).toBeNull();
  });

  it('leaves the total empty when the page has no order total, and when it states two', () => {
    const { original, body } = load('amazon-ordered-en-1');
    const noTotal = readBody(original, { text: body.text.replace(/Order Total:\s*\$[\d.,]+/i, ''), html: null }, '2023-12-10');
    expect(noTotal.suggested?.totalMinor).toBeUndefined();
    const two = readBody(original, { text: `${body.text}\nOrder Total: $12.00`, html: null }, '2023-12-10');
    expect(two.suggested?.totalMinor).toBeUndefined();
  });

  it('a refund keeps its amount empty', () => {
    const { original, body } = load('amazon-ordered-en-1');
    const refund = readBody({ ...original, subject: 'Your refund for order' }, body, '2023-12-10');
    expect(refund.classification.kind).toBe('refund');
    expect(refund.suggested?.totalMinor).toBeUndefined();
  });
});

describe('eBay order confirmation', () => {
  const r = read('ebay-ordered-en-1', '2023-05-09');

  it('reads the charged total (item plus shipping), not the item price', () => {
    expect(r.suggested?.totalMinor?.value).toBe('4441');
    expect(r.suggested?.currency?.value).toBe('USD');
  });

  it('reads eBay as the vendor (never the seller), the order number and the email date', () => {
    expect(r.suggested?.vendorName?.value).toBe('eBay');
    expect(r.suggested?.documentNumber?.value).toBe('27-00001-00001');
    expect(r.suggested?.date?.value).toBe('2023-05-09');
    expect(r.orderRefHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('eBay order update (shipped)', () => {
  it.each(['ebay-shipped-en-1', 'ebay-shipped-en-2'])('%s suggests no total even if forced through the reader', (name) => {
    const { original, body } = load(name);
    const forced = readBody({ ...original, subject: 'Order confirmed' }, body, '2023-05-09');
    expect(forced.suggested?.totalMinor).toBeUndefined();
  });
});
