import { describe, expect, it } from 'vitest';
import { readSchemaOrder } from '../../../receipts/extract/schema-order.js';
import { classify, isNotAPurchase, shopOf } from '../classify.js';
import { readBody } from '../pipeline.js';

/**
 * MUT-1074: shop and kind, schema.org Order markup, and what a body-only email suggests. Synthetic strings that mimic
 * the shapes shops use; the per-shop rules and their 90% accuracy gate wait for the real emails (MUT-1068).
 */
const ld = (obj: unknown) => `<html><body><script type="application/ld+json">${JSON.stringify(obj)}</script><p>Order</p></body></html>`;
const ORDER = { '@context': 'https://schema.org', '@type': 'Order', orderNumber: 'A-1001', orderDate: '2026-11-30T10:12:00+02:00', seller: { '@type': 'Organization', name: 'Example Shop' }, totalPaymentDue: { '@type': 'PriceSpecification', price: '49.90', priceCurrency: 'USD' } };

describe('classify (MUT-1074 AC8)', () => {
  it('finds the known shops by the original sender and everything else is other', () => {
    expect(shopOf('Orders <orders@mail.aliexpress.com>')).toBe('aliexpress');
    expect(shopOf('auto-confirm@amazon.co.uk')).toBe('amazon');
    expect(shopOf('x@shein.com')).toBe('shein');
    expect(shopOf('x@orders.asos.com')).toBe('asos');
    expect(shopOf('x@ebay.de')).toBe('ebay');
    expect(shopOf('x@next.co.uk')).toBe('next');
    expect(shopOf('x@notamazon.com')).toBe('other');
    expect(shopOf(null)).toBe('other');
  });

  it.each([
    ['Your order has shipped', 'shipping'],
    ['Your package has been delivered', 'delivery'],
    ['Your refund is on its way', 'refund'],
    ['Order cancelled', 'cancellation'],
    ['Order confirmation #123', 'order'],
    ['Payment received', 'payment'],
    ['تم شحن طلبك', 'shipping'],
    ['تم إلغاء الطلب', 'cancellation'],
    ['אישור הזמנה', 'order'],
    ['נשלחה ההזמנה שלך', 'shipping'],
    ['Weekly deals', 'other'],
  ])('"%s" is %s', (subject, kind) => {
    expect(classify({ from: 'x@amazon.com', subject, body: '' }).kind).toBe(kind);
  });

  it('files nothing only for a known shop\'s shipping, delivery or cancellation', () => {
    expect(isNotAPurchase(classify({ from: 'x@amazon.com', subject: 'Your order has shipped', body: '' }))).toBe(true);
    expect(isNotAPurchase(classify({ from: 'x@amazon.com', subject: 'Order confirmation', body: '' }))).toBe(false);
    expect(isNotAPurchase(classify({ from: 'x@amazon.com', subject: 'Refund issued', body: '' }))).toBe(false);
    expect(isNotAPurchase(classify({ from: 'x@unknown-shop.com', subject: 'Your order has shipped', body: '' }))).toBe(false);
  });
});

describe('schema.org Order (MUT-1074 AC10)', () => {
  it('reads total, currency, date, vendor and order number', () => {
    expect(readSchemaOrder(ld(ORDER))).toEqual({ multiOrder: false, orderRef: 'A-1001', date: '2026-11-30', vendor: 'Example Shop', currency: 'USD', totalMinor: '4990' });
  });

  it('reads nothing it was not told: no markup is null, no price leaves the total empty, an odd currency is named, not converted', () => {
    expect(readSchemaOrder('<p>hello</p>')).toBeNull();
    expect(readSchemaOrder(ld({ ...ORDER, totalPaymentDue: undefined }))).toMatchObject({ multiOrder: false, orderRef: 'A-1001' });
    expect(readSchemaOrder(ld({ ...ORDER, totalPaymentDue: { price: '10', priceCurrency: 'GBP' } }))).toMatchObject({ unsupportedCurrency: 'GBP' });
    expect(readSchemaOrder(ld({ ...ORDER, totalPaymentDue: { price: '10.999', priceCurrency: 'USD' } }))?.totalMinor).toBeUndefined();
  });

  it('two orders in one email are marked, never read', () => {
    expect(readSchemaOrder(ld([ORDER, { ...ORDER, orderNumber: 'A-1002' }]))).toEqual({ multiOrder: true });
  });
});

describe('what a body-only email suggests (MUT-1074)', () => {
  const original = { from: 'orders@shein.com', subject: 'Order confirmation', date: null };

  it('suggests the markup\'s fields with source rules and a hashed order reference', () => {
    const r = readBody(original, { text: 'Order', html: ld(ORDER) });
    expect(r.shop).toBe('shein');
    expect(r.orderRefHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.suggested?.totalMinor).toEqual({ value: '4990', source: 'rules', confidence: 0.9 });
    expect(r.suggested?.vendorName?.value).toBe('Example Shop');
    expect(readBody(original, { text: 'Order', html: ld(ORDER) }).orderRefHash).toBe(r.orderRefHash);
  });

  it('a refund keeps its amount empty and more than one order suggests nothing', () => {
    const refund = readBody({ ...original, subject: 'Your refund' }, { text: 'Refund', html: ld(ORDER) });
    expect(refund.classification.kind).toBe('refund');
    expect(refund.suggested?.totalMinor).toBeUndefined();
    expect(refund.suggested?.vendorName).toBeDefined();
    const multi = readBody(original, { text: 'Orders', html: ld([ORDER, { ...ORDER, orderNumber: 'B-2' }]) });
    expect(multi.suggested).toBeNull();
    expect(multi.orderRefHash).toBeNull();
  });

  it('an unknown shop has no dedupe key, and an email without markup suggests nothing', () => {
    expect(readBody({ ...original, from: 'x@unknown.example' }, { text: 'Order', html: ld(ORDER) }).orderRefHash).toBeNull();
    expect(readBody(original, { text: 'Order 49.90', html: '<p>Order 49.90</p>' }).suggested).toBeNull();
  });
});
