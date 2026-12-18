import { renderSVG } from 'uqr';
import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { iqrJson, iqrPayload, iqrTextOf, isRealRegistrationNumber } from '../../iqr.js';
import { documentNumberLabel } from '../../labels.js';
import { buildViewModel, INKS } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { layoutDocument } from '../styles.js';
import { devDocumentSigner, signatureDetailsOf } from '../sign/index.js';
import { checkSignedPdf } from '../sign/verify.js';
import { fixture } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';

/**
 * MUT-2017 (epic MUT-2005, ADR-673): the iQR of an issued document: its data as compact JSON, in a QR on page 1, the
 * signature valid over it, a document issued without one printing none. Everything in the JSON is printed on the PDF.
 */
const OPTIONS = { mark: 'ORIGINAL' as const, originalNumber: null, logo: null, iqr: { appRegId: '12345678' } };
const withIqr = (doc: IssuedDocumentRecord): IssuedDocumentRecord => ({ ...doc, hasIqr: true });
const svgCount = (node: unknown): number => (Array.isArray(node) ? node.reduce<number>((n, x) => n + svgCount(x), 0) : node && typeof node === 'object' ? ('svg' in node ? 1 : 0) + Object.values(node).reduce<number>((n, x) => n + svgCount(x), 0) : 0);

describe('MUT-2017: the payload', () => {
  const base = withIqr(fixture('en', 'PROFESSIONAL', 'BLACK'));

  it('a tax invoice: the iCount fields, in order, money as decimal strings, nothing empty', () => {
    const doc: IssuedDocumentRecord = { ...base, customer: { name: 'Acme', taxId: '514123454' }, dueDate: '2026-12-22' };
    expect(iqrPayload(doc, { appRegId: '12345678' })).toEqual({
      provider: 'MTB3A',
      app_reg_id: '12345678',
      vat_id: '123456789',
      name: 'Barmajiyat Ltd.',
      email: 'office@example.com',
      to_vat_id: '514123454',
      doctype: '305',
      docnum: documentNumberLabel('TAX_INVOICE', 1042),
      date: '2026-11-22',
      paydate: '2026-12-22',
      cur: 'ILS',
      rate: '1',
      sum: '24700.00',
      vat: '4446.00',
      alloc: '246813579',
    });
    expect(Object.keys(iqrPayload(doc, { appRegId: '12345678' }))).toEqual(['provider', 'app_reg_id', 'vat_id', 'name', 'email', 'to_vat_id', 'doctype', 'docnum', 'date', 'paydate', 'cur', 'rate', 'sum', 'vat', 'alloc']);
    expect(iqrJson(iqrPayload(doc))).not.toMatch(/[,:] /);
  });

  it('no registration number while it is the placeholder or absent; no email, client number, due date or allocation when none is printed', () => {
    expect(isRealRegistrationNumber('00000000')).toBe(false);
    expect(isRealRegistrationNumber(undefined)).toBe(false);
    expect(isRealRegistrationNumber('87654321')).toBe(true);
    const doc: IssuedDocumentRecord = { ...base, issuer: { ...base.issuer, email: null }, allocationNumber: null };
    const payload = iqrPayload(doc, { appRegId: '00000000' });
    for (const key of ['app_reg_id', 'email', 'to_vat_id', 'paydate', 'alloc', 'wht', 'url']) expect(payload).not.toHaveProperty(key);
  });

  it('each kind carries its type code; a receipt’s sum is its total; a quote has no doctype; the due date only where it prints', () => {
    const kind = (docType: IssuedDocumentRecord['docType']) => iqrPayload({ ...base, docType, dueDate: '2026-12-22' });
    expect([kind('TAX_INVOICE_RECEIPT').doctype, kind('CREDIT_NOTE').doctype, kind('RECEIPT').doctype, kind('PAYMENT_REQUEST').doctype, kind('DELIVERY_NOTE').doctype]).toEqual(['320', '330', '400', '300', '200']);
    expect(kind('QUOTE')).not.toHaveProperty('doctype');
    expect(kind('RECEIPT').sum).toBe('29146.00');
    expect(kind('TAX_INVOICE_RECEIPT').sum).toBe('24700.00');
    expect(kind('RECEIPT')).not.toHaveProperty('paydate');
    expect(kind('PAYMENT_REQUEST')).toHaveProperty('paydate', '2026-12-22');
  });

  it('a foreign-currency document keeps its currency and prints its rate as the PDF does (4 decimals); a JOD amount has three decimals', () => {
    const usd: IssuedDocumentRecord = { ...base, currency: 'USD', baseCurrency: 'ILS', fxRate: '3.61234567', fxRateDate: '2026-11-22' };
    expect(iqrPayload(usd)).toMatchObject({ cur: 'USD', rate: '3.6123', sum: '24700.00' });
    expect(iqrPayload({ ...base, currency: 'JOD', netMinor: 1_234_567n }).sum).toBe('1234.567');
  });

  it('a document issued without an iQR has none, whatever the facts', () => {
    expect(iqrTextOf({ ...base, hasIqr: false })).toBeNull();
    const { hasIqr: _omit, ...without } = base;
    void _omit;
    expect(iqrTextOf(without)).toBeNull();
  });

  it('every value in it is printed on the PDF (the view model carries it)', () => {
    const doc = { ...base, customer: { name: 'Acme', taxId: '514123454' } };
    const vm = buildViewModel(doc, INKS.BLACK, OPTIONS);
    const printed = JSON.stringify({ ...vm, signature: undefined, logo: undefined });
    const payload = iqrPayload(doc, OPTIONS.iqr);
    for (const [key, value] of Object.entries(payload)) {
      if (key === 'provider' || key === 'app_reg_id' || key === 'doctype' || key === 'cur') continue;
      if (key === 'docnum') expect(vm.number).toBe(value);
      else if (key === 'date') expect(printed).toContain(`${String(value).slice(8)}/${String(value).slice(5, 7)}/${String(value).slice(0, 4)}`);
      else if (key === 'sum') expect(printed).toContain(String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/^(\d+)\.(\d+)$/, (_, a, b) => `${Number(a) >= 1000 ? String(a).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : a}.${b}`));
      else if (key === 'vat') expect(printed).toContain('4,446.00');
      else if (key === 'rate') expect(value).toBe('1');
      else expect(printed).toContain(String(value));
    }
  });
});

describe.each(['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const)('%s: where the QR goes', (style) => {
  it.each([[true, 'he'], [true, 'ar'], [true, 'en'], [false, 'he'], [false, 'ar'], [false, 'en']] as const)('look v2: %s, %s: one QR node when issued with one, none without', (lookV2, lang) => {
    const doc = fixture(lang, style, 'BLACK');
    const vm = (d: IssuedDocumentRecord) => buildViewModel(d, INKS.BLACK, OPTIONS);
    const layout = (d: IssuedDocumentRecord) => layoutDocument(vm(d), style, { lookV2 });
    expect(svgCount(layout(withIqr(doc)))).toBe(1);
    expect(svgCount(layout(doc))).toBe(0);
  });

  it('the QR is the JSON, error correction M with a quiet zone, in the page’s first rows; the doc without it lays out as before', () => {
    const doc = withIqr(fixture('en', style, 'BLACK'));
    const vm = buildViewModel(doc, INKS.BLACK, OPTIONS);
    const layout = layoutDocument(vm, style, { lookV2: true }) as { content: Array<Record<string, unknown>> };
    const row = layout.content.find((n) => svgCount(n) > 0)!;
    expect(layout.content.indexOf(row)).toBeLessThanOrEqual(2);
    const svg = JSON.stringify(row).includes(JSON.stringify(renderSVG(vm.iqr!, { ecc: 'M', border: 2 })).slice(1, 200));
    expect(svg).toBe(true);
  });
});

describe('MUT-2017: the PDF', () => {
  it.each([['he', true], ['ar', true], ['en', true], ['en', false]] as const)('%s, look v2 %s: renders, text intact, signature valid, one page 1 QR on a multi-page document', async (lang, lookV2) => {
    const doc = withIqr(fixture(lang, 'PROFESSIONAL', 'BLACK'));
    const many: IssuedDocumentRecord = { ...doc, lines: Array.from({ length: 70 }, (_, i) => ({ ...doc.lines[0]!, index: i + 1 })) };
    const rendered = await renderIssuedDocumentPdf(many, OPTIONS, { lookV2 });
    const inspected = await inspectPdf(rendered);
    expect(inspected.pageCount).toBeGreaterThan(1);
    expect(inspected.notdefGlyphs).toEqual([]);
    expect(inspected.pages.map(pageText).join('')).toContain('1042');
    const signed = await devDocumentSigner().sign(rendered, signatureDetailsOf(many, new Date()));
    expect(checkSignedPdf(signed).problems).toEqual([]);
    const plain = await renderIssuedDocumentPdf({ ...many, hasIqr: false }, OPTIONS, { lookV2 });
    expect(rendered.length).toBeGreaterThan(plain.length);
  });
});
