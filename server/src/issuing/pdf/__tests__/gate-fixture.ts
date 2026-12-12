import type { IssuedDocumentRecord } from '../../../repositories/ports.js';

/**
 * MUT-640: the three-script gate's corpus and fixture (moved here from gate.test.ts by MUT-1614, which gates the
 * second look on the same documents): every document quotes the other scripts.
 */
export type Lang = 'he' | 'ar' | 'en';
export const CORPUS: Record<Lang, { customer: string; lines: [string, string]; words: string[]; firstAndLast?: [string, string] }> = {
  he: {
    customer: 'Acme Digital Ltd.',
    lines: ['פיתוח אפליקציית Flutter (iOS + Android) ספרינט 3', 'חיבור ל־API של שע״ם (Invoices v1)'],
    words: ['חשבונית', 'מקור', 'Acme', 'Digital', 'פיתוח', 'Flutter', 'ספרינט', 'Invoices', '1042', '29,146.00', '₪', 'ברמג׳יאת'],
    firstAndLast: ['פיתוח', 'ספרינט'],
  },
  ar: {
    customer: 'שירותי הגליל בע״מ',
    lines: ['تطوير تطبيق Flutter (iOS + Android) الدورة 3', 'الربط مع API سلطة الضرائب (Invoices v1)'],
    words: ['فاتورة', 'ضريبية', 'שירותי', 'הגליל', 'تطوير', 'Flutter', 'الدورة', 'سلطة', '1042', '29,146.00', '₪', 'חשבונית'],
    firstAndLast: ['تطوير', 'الدورة'],
  },
  en: {
    customer: 'مكتب الناصرة للمحاسبة',
    lines: ['Flutter app development (iOS + Android) Sprint 3', 'SHAAM API integration (Invoices v1)'],
    words: ['Tax', 'Invoice', 'Original', 'مكتب', 'الناصرة', 'Flutter', 'Sprint', 'SHAAM', '1042', '29,146.00', '₪', 'חשבונית'],
  },
};

export function fixture(lang: Lang, style: string, ink: 'BLACK' | 'BLUE'): IssuedDocumentRecord {
  const c = CORPUS[lang];
  return {
    id: '00000000-0000-4000-8000-000000000001',
    organizationId: '00000000-0000-4000-8000-000000000002',
    docType: 'TAX_INVOICE',
    number: 1042,
    documentDate: '2026-11-22',
    issuedAt: new Date('2026-11-22T10:00:00Z'),
    currency: 'ILS',
    subtotalMinor: 2_570_000n,
    discountMinor: 100_000n,
    netMinor: 2_470_000n,
    vatRateBasisPoints: 1800,
    vatMinor: 444_600n,
    grossMinor: 2_914_600n,
    pricesIncludeVat: false,
    issuer: { legalName: lang === 'ar' ? 'شركة برمجيات م.ض.' : lang === 'en' ? 'Barmajiyat Ltd.' : 'ברמג׳יאת בע״מ', vatId: '123456789', dealerType: 'COMPANY', address: lang === 'en' ? '12 Hermon St' : 'רח׳ החרמון 12', city: 'Nazareth', phone: '04-6123456', email: 'office@example.com', website: null },
    customerId: '00000000-0000-4000-8000-000000000003',
    customer: { name: c.customer },
    language: lang,
    style,
    ink,
    notes: null,
    originalId: null,
    paymentDetails: null,
    paymentLines: [],
    allocationNumber: '246813579',
    allocationSource: 'API',
    receivableId: null,
    paymentId: null,
    shareReceivableId: null,
    creditId: null,
    refundId: null,
    projectId: null,
    coreVersion: '1.0.0',
    jurisdiction: 'IL',
    jurisdictionPackVersion: '1.0.0',
    createdByUserId: '00000000-0000-4000-8000-000000000004',
    requestKey: 'k',
    dueDate: null,
    lines: [
      { index: 1, description: c.lines[0], kind: 'SERVICE', quantityMilli: 40_000n, unitPriceMinor: 45_000n, discountMinor: 0n, netMinor: 1_800_000n, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: 324_000n },
      { index: 2, description: c.lines[1], kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 770_000n, discountMinor: 0n, netMinor: 770_000n, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: 120_600n },
    ],
  };
}

export const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');
