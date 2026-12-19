import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord, IssuedPaymentLine } from '../../../repositories/ports.js';
import { buildViewModel, INKS } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';

/**
 * MUT-1481 (L7): the PDF prints how a document was paid. Several lines print one row each (method and its details, then
 * its amount) and the change; one line prints as before, with a card's last 4 and a cash line's tendered and change.
 * Snapshots in Arabic, Hebrew and English.
 */
const line = (index: number, over: Partial<IssuedPaymentLine>): IssuedPaymentLine => ({ index, method: 'CASH', amountMinor: 0n, receivedOn: '2026-12-12', reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: null, chequeId: null, ...over });

function receipt(language: string, paymentLines: IssuedPaymentLine[]): IssuedDocumentRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    organizationId: '00000000-0000-4000-8000-000000000002',
    docType: 'RECEIPT',
    number: 12,
    documentDate: '2026-12-12',
    issuedAt: new Date('2026-12-12T10:00:00Z'),
    currency: 'ILS',
    subtotalMinor: 118_000n,
    discountMinor: 0n,
    netMinor: 118_000n,
    vatRateBasisPoints: 0,
    vatMinor: 0n,
    grossMinor: 118_000n,
    pricesIncludeVat: false,
    issuer: { legalName: 'Barmajiyat Ltd.', dealerType: 'COMPANY' },
    customer: { name: 'Acme' },
    lines: [],
    language,
    style: 'MODERN',
    ink: 'BLACK',
    paymentDetails: { method: paymentLines[0]!.method, reference: paymentLines[0]!.reference, receivedOn: paymentLines[0]!.receivedOn },
    paymentLines,
  } as unknown as IssuedDocumentRecord;
}

const SPLIT = [
  line(0, { method: 'CASH', amountMinor: 50_000n, tenderedMinor: 60_000n }),
  line(1, { method: 'CARD', amountMinor: 18_000n, cardLast4: '1234', cardIssuer: 'Isracard' }),
  line(2, { method: 'CHEQUE', amountMinor: 50_000n, cheque: { number: '777', bankCode: '12', branch: '600', account: '987654', maturityOn: '2026-12-20' } }),
];

const rows = (language: string, lines: IssuedPaymentLine[]) => buildViewModel(receipt(language, lines), INKS.BLACK, { mark: 'ORIGINAL', originalNumber: null, logo: null }).payment;

describe('MUT-1481: the payments on the PDF', () => {
  it.each(['ar', 'he', 'en'])('%s: several lines print one row each, then the change', (language) => {
    expect(rows(language, SPLIT)).toMatchSnapshot();
  });

  it.each(['ar', 'he', 'en'])('%s: one cash line prints its tendered amount and the change', (language) => {
    expect(rows(language, [line(0, { method: 'CASH', amountMinor: 118_000n, tenderedMinor: 120_000n })])).toMatchSnapshot();
  });

  it('one line without the new fields prints exactly as before', () => {
    expect(rows('en', [line(0, { method: 'BANK', amountMinor: 118_000n, reference: 'TRX-9' })])).toEqual([
      { label: 'Payment', value: 'Bank transfer' },
      { label: 'Reference', value: 'TRX-9' },
      { label: 'Received on', value: '12/12/2026' },
    ]);
  });

  it('a multi-line receipt renders to a PDF in each language and both looks', async () => {
    for (const language of ['ar', 'he', 'en']) {
      for (const lookV2 of [false, true]) {
        const bytes = await renderIssuedDocumentPdf(receipt(language, SPLIT), { mark: 'ORIGINAL', originalNumber: null, logo: null }, { lookV2 });
        expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe('%PDF');
      }
    }
  });
});

describe('MUT-1322 (ADR-705): withholding tax on the PDF', () => {
  const withheld = (language: string) => ({ ...receipt(language, [line(0, { method: 'BANK', amountMinor: 112_100n })]), withheldMinor: 5_900n, withholdingRateBp: 500 }) as IssuedDocumentRecord;
  const model = (language: string) => buildViewModel(withheld(language), INKS.BLACK, { mark: 'ORIGINAL', originalNumber: null, logo: null });

  it('the grand total is the gross, then what was withheld and what came in', () => {
    const m = model('en');
    expect(m.grand).toEqual({ label: 'Total before withholding tax', value: '₪1,180.00' });
    expect(m.payment.slice(0, 2)).toEqual([
      { label: 'Withholding tax (5%)', value: '₪59.00' },
      { label: 'Received', value: '₪1,121.00' },
    ]);
  });

  it.each(['ar', 'he'])('%s: the same three figures', (language) => {
    const m = model(language);
    expect(m.payment.slice(0, 2).map((r) => r.value)).toEqual([expect.stringContaining('59.00'), expect.stringContaining('1,121.00')]);
    expect(m.grand?.value).toContain('1,180.00');
  });

  it('renders to a PDF in each language', async () => {
    for (const language of ['ar', 'he', 'en']) {
      const bytes = await renderIssuedDocumentPdf(withheld(language), { mark: 'ORIGINAL', originalNumber: null, logo: null }, { lookV2: true });
      expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe('%PDF');
    }
  });
});
