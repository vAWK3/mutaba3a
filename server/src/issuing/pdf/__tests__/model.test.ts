import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord, JsonObject } from '../../../repositories/ports.js';
import { buildViewModel, INKS, type PdfRenderOptions } from '../model.js';

/** MUT-1618: the signature area's data (ux.md §6). Layouts come with MUT-1614; the model always carries it. */
const IMG = new Uint8Array([1, 2, 3]);
const STAMP = new Uint8Array([4, 5, 6]);

function doc(language: string, issuer: JsonObject = {}): IssuedDocumentRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    organizationId: '00000000-0000-4000-8000-000000000002',
    docType: 'TAX_INVOICE',
    number: 7,
    documentDate: '2026-12-08',
    issuedAt: new Date('2026-12-08T10:00:00Z'),
    currency: 'ILS',
    subtotalMinor: 100_000n,
    discountMinor: 0n,
    netMinor: 100_000n,
    vatRateBasisPoints: 1800,
    vatMinor: 18_000n,
    grossMinor: 118_000n,
    pricesIncludeVat: false,
    issuer: { legalName: 'Barmajiyat Ltd.', dealerType: 'COMPANY', ...issuer },
    customer: { name: 'Acme' },
    lines: [],
    language,
    style: 'MODERN',
    ink: 'BLACK',
  } as unknown as IssuedDocumentRecord;
}

const options = (over: Partial<PdfRenderOptions> = {}): PdfRenderOptions => ({ mark: 'ORIGINAL', originalNumber: null, logo: null, ...over });
const full = { signatureId: 's1', stampId: 't1', signerName: 'Basel Sader', signLine: true };
const sig = (d: IssuedDocumentRecord, o: PdfRenderOptions) => buildViewModel(d, INKS.BLACK, o).signature;

describe('view model: signature area (MUT-1618)', () => {
  it.each([
    ['he', 'נחתם דיגיטלית', 'טיוטה · לא נחתם', 'חתימה'],
    ['ar', 'موقّع رقميًا', 'مسودة · غير موقّعة', 'التوقيع'],
    ['en', 'Digitally signed', 'Draft · not signed', 'Signature'],
  ])('%s: labels for the signed copy, the draft and the hand line', (language, signed, draft, line) => {
    const d = doc(language, full);
    expect(sig(d, options({ mark: 'ORIGINAL' })).digital).toEqual({ state: 'signed', label: signed, name: 'Barmajiyat Ltd.', date: '08/12/2026' });
    expect(sig(d, options({ mark: 'COPY' })).digital.state).toBe('signed');
    expect(sig(d, options({ mark: 'DRAFT' })).digital).toMatchObject({ state: 'draft', label: draft });
    expect(sig(d, options()).handLine).toEqual({ label: line });
  });

  it('carries image, signer, stamp and hand line when all are set', () => {
    const s = sig(doc('he', full), options({ signatureImage: IMG, stampImage: STAMP }));
    expect(s.image).toEqual(Buffer.from(IMG));
    expect(s.signerName).toBe('Basel Sader');
    expect(s.stamp).toEqual(Buffer.from(STAMP));
    expect(s.handLine).not.toBeNull();
  });

  it('a stamp with no signature image is allowed; the signer name needs an image to sit under', () => {
    const s = sig(doc('he', { stampId: 't1', signerName: 'Basel Sader' }), options({ stampImage: STAMP }));
    expect(s.stamp).not.toBeNull();
    expect(s.image).toBeNull();
    expect(s.signerName).toBeNull();
    expect(s.handLine).toBeNull();
  });

  it('a signature image without a stamp, and with the hand line off', () => {
    const s = sig(doc('he', { signatureId: 's1', signLine: false }), options({ signatureImage: IMG }));
    expect(s.image).not.toBeNull();
    expect(s.stamp).toBeNull();
    expect(s.handLine).toBeNull();
  });

  it('an image the snapshot does not name is never printed, whatever the caller passes', () => {
    const s = sig(doc('he', {}), options({ signatureImage: IMG, stampImage: STAMP }));
    expect(s).toMatchObject({ image: null, stamp: null, signerName: null, handLine: null });
  });

  it('a document from before MUT-1633 (no keys) has the digital mark only', () => {
    const s = sig(doc('en'), options());
    expect(s).toEqual({ digital: { state: 'signed', label: 'Digitally signed', name: 'Barmajiyat Ltd.', date: '08/12/2026' }, image: null, signerName: null, stamp: null, handLine: null, receiverLine: null });
  });
});

describe('view model: the document this one stands on', () => {
  const lineOf = (docType: string, originalNumber: string, language = 'en') =>
    buildViewModel({ ...doc(language), docType, dueDate: '2026-12-31', jurisdictionPackVersion: '1.3.0' } as IssuedDocumentRecord, INKS.BLACK, options({ originalNumber })).meta.find((m) => m.value === originalNumber)?.label;

  it.each(['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'])('MUT-2539: a %s made from a delivery note names the note, never a receipt', (docType) => {
    expect([lineOf(docType, '200-0007', 'he'), lineOf(docType, '200-0007', 'ar'), lineOf(docType, '200-0007')]).toEqual(['תעודת משלוח', 'سند تسليم', 'Delivery note']);
  });

  it('a tax invoice for a receipt or a transaction invoice keeps its own line', () => {
    expect([lineOf('TAX_INVOICE', '7'), lineOf('TAX_INVOICE', 'PR-0007')]).toEqual(['For receipt', 'For transaction invoice']);
  });
});

describe('view model: a delivery note (MUT-2143)', () => {
  const note = (language: string) => ({ ...doc(language, full), docType: 'DELIVERY_NOTE', exitTime: '14:35' }) as IssuedDocumentRecord;

  it.each([
    ['he', 'אינה חשבונית מס', 'יציאה'],
    ['ar', 'ليست فاتورة ضريبية', 'ساعة الخروج'],
    ['en', 'Not a tax invoice', 'Exit time'],
  ])('MUT-2143: %s: says it is not a tax invoice, carries the exit time, both signature lines and the copy mark', (language, notice, exitTime) => {
    const original = buildViewModel(note(language), INKS.BLACK, options());
    const copy = buildViewModel(note(language), INKS.BLACK, options({ mark: 'COPY' }));
    for (const model of [original, copy]) {
      expect(model.notice).toBe(notice);
      expect(model.meta.find((m) => m.value === '14:35')?.label).toContain(exitTime);
      expect(model.signature.handLine?.label).toBe(model.labels.issuerSignature);
      expect(model.signature.receiverLine?.label).toBe(model.labels.receivedBy);
      expect([model.labels.issuerSignature, model.labels.receivedBy].every((label) => label.length > 0)).toBe(true);
    }
    expect([original.mark, copy.mark]).toEqual([original.labels.original, original.labels.copy]);
    expect(copy.mark).not.toBe(original.mark);
  });
});
