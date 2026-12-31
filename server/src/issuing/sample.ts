import type { IssuedDocumentRecord, IssuerDetailsRecord, JsonObject } from '../repositories/ports.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import { ownTaxOf } from './own-tax.js';
import type { DocumentLanguage } from './labels.js';
import { ISSUING_CORE_VERSION } from './version.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-1615: the sample document the letterhead preview prints (a draft: no number is taken, nothing is stored or
 * signed). The business block is the profile's saved details, or a neutral sample while it has none; the lines are
 * fixed, in the document's language.
 */
export const SAMPLE_DOC_TYPES = ['TAX_INVOICE', 'RECEIPT', 'PAYMENT_REQUEST'] as const satisfies readonly IssuedDocType[];
export type SampleDocType = (typeof SAMPLE_DOC_TYPES)[number];

const WORDS: Record<DocumentLanguage, { business: string; address: string; city: string; customer: string; contact: string; customerAddress: string; lines: readonly [string, string, string, string]; notes: string }> = {
  he: { business: 'סטודיו לדוגמה', address: 'רח׳ הדגל 1', city: 'נצרת', customer: 'לקוח לדוגמה בע״מ', contact: 'דנה לוי', customerAddress: 'רח׳ הבנקים 7, חיפה', lines: ['עיצוב זהות חזותית', 'עיצוב אריזות', 'צילום מוצרים', 'כרטיסי ביקור'], notes: 'תודה על שיתוף הפעולה' },
  ar: { business: 'استوديو للعيّنة', address: 'شارع العلم 1', city: 'الناصرة', customer: 'زبون للعيّنة م.ض.', contact: 'سمير خوري', customerAddress: 'شارع البنوك 7، حيفا', lines: ['تصميم هوية بصرية', 'تصميم تغليف', 'تصوير منتجات', 'بطاقات عمل'], notes: 'شكرًا على ثقتكم' },
  en: { business: 'Sample Studio', address: '1 Flag St', city: 'Nazareth', customer: 'Sample Client Ltd.', contact: 'Dana Levi', customerAddress: '7 Banks St, Haifa', lines: ['Visual identity', 'Packaging design', 'Product photography', 'Business cards'], notes: 'Thank you for your business' },
};

const LINES: ReadonlyArray<readonly [bigint, bigint]> = [
  [1_000n, 650_000n],
  [3_000n, 120_000n],
  [1_000n, 180_000n],
  [500_000n, 60n],
];

export interface SampleInput {
  docType: SampleDocType;
  language: DocumentLanguage;
  style: string;
  /** The picked accent, or null for the style's default. */
  accent: string | null;
  signLine: boolean;
  signerName: string | null;
  issuer: IssuerDetailsRecord | null;
  /** The business's rules: its country's, or the core ones. */
  rules: JurisdictionPack;
  /** The ids of the images the sample prints ('current' choices that exist); bytes are handed to the renderer apart. */
  logoId: string | null;
  signatureId: string | null;
  stampId: string | null;
  organizationId: string;
  now: Date;
  /** MUT-2809: the printed account's block, as issuing would freeze it; null = none. */
  transfer?: JsonObject | null;
}

export function sampleDocument(input: SampleInput): IssuedDocumentRecord {
  const w = WORDS[input.language];
  const { issuer, rules } = input;
  const ownTax = issuer ? ownTaxOf(rules, issuer, null) : null;
  const rate = rules.vat.statutory ? rules.vat.rateOn(input.now.toISOString().slice(0, 10)) : (ownTax?.rateBasisPoints ?? 0);
  const lines = LINES.map(([quantityMilli, unitPriceMinor], i) => {
    const netMinor = (quantityMilli * unitPriceMinor) / 1000n;
    return { index: i + 1, description: w.lines[i] as string, kind: 'SERVICE' as const, quantityMilli, unitPriceMinor, discountMinor: 0n, netMinor, pricesIncludeVat: false, vatRateBasisPoints: rate, vatMinor: (netMinor * BigInt(rate)) / 10_000n };
  });
  const net = lines.reduce((sum, l) => sum + l.netMinor, 0n);
  const vat = lines.reduce((sum, l) => sum + l.vatMinor, 0n);
  const today = input.now.toISOString().slice(0, 10);
  const snapshot: JsonObject = {
    legalName: issuer?.legalName ?? w.business,
    vatId: issuer?.vatId ?? '123456782',
    country: issuer?.country ?? rules.country,
    dealerType: issuer?.dealerType ?? rules.dealer.types[0]!.value,
    ...(ownTax && input.docType !== 'RECEIPT' ? { taxName: ownTax.name } : {}),
    address: issuer?.address ?? w.address,
    city: issuer?.city ?? w.city,
    phone: issuer?.phone ?? '050-1234567',
    email: issuer?.email ?? 'hello@example.com',
    website: issuer?.website ?? null,
    ...(issuer?.footerNote ? { footerNote: issuer.footerNote } : {}),
    ...(input.accent ? { accent: input.accent } : {}),
    signLine: input.signLine,
    ...(input.transfer ? { transfer: input.transfer } : {}),
    ...(input.logoId ? { logoId: input.logoId } : {}),
    ...(input.signatureId ? { signatureId: input.signatureId, ...(input.signerName ? { signerName: input.signerName } : {}) } : {}),
    ...(input.stampId ? { stampId: input.stampId } : {}),
  };
  const receipt = input.docType === 'RECEIPT';
  return {
    id: '00000000-0000-0000-0000-000000000000',
    organizationId: input.organizationId,
    docType: input.docType,
    number: 1,
    documentDate: today,
    issuedAt: input.now,
    currency: rules.currency.base,
    subtotalMinor: net,
    discountMinor: 0n,
    netMinor: net,
    vatRateBasisPoints: receipt ? 0 : rate,
    vatMinor: receipt ? 0n : vat,
    grossMinor: receipt ? net : net + vat,
    pricesIncludeVat: false,
    issuer: snapshot,
    customerId: null,
    customer: { name: w.customer, contactName: w.contact, address: w.customerAddress },
    language: input.language,
    style: input.style,
    ink: 'BLACK',
    notes: w.notes,
    originalId: null,
    paymentDetails: receipt ? { method: 'BANK', reference: null, receivedOn: today } : null,
    // MUT-1481: read from paymentDetails (linesOfDocument).
    paymentLines: [],
    allocationNumber: null,
    allocationSource: null,
    receivableId: null,
    paymentId: null,
    shareReceivableId: null,
    creditId: null,
    refundId: null,
    projectId: null,
    coreVersion: ISSUING_CORE_VERSION,
    jurisdiction: rules.country,
    jurisdictionPackVersion: rules.version,
    createdByUserId: '00000000-0000-0000-0000-000000000000',
    requestKey: '',
    dueDate: receipt ? null : today,
    lines: receipt ? lines.map((l) => ({ ...l, vatRateBasisPoints: 0, vatMinor: 0n })) : lines,
  };
}
