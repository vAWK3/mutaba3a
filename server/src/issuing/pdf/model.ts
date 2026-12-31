import type { BrandPageLayout, IssuedDocumentRecord, IssuedPaymentLine } from '../../repositories/ports.js';
import { percentText } from '../withholding.js';
import { israeliBankByCode } from '../../banking/israeli-banks.js';
import { roundHalfUpDiv } from '../../vat.js';
import { HOME_COUNTRY } from '../export.js';
import { CANCELLED_MARK, DELIVERY_NOTE_NOTICE, DOCUMENT_LANGUAGES, docTypeTitle, documentNumberLabel, EXPIRED_MARK, LEGACY_PAYMENT_REQUEST_NOTICE, packBefore, PAYMENT_REQUEST_NOTICE, TITLES_RENAMED_IN_PACK, type DocumentLanguage } from '../labels.js';
import { issuedUnderCore } from '../../jurisdictions/core.js';
import { coreLabels, PDF_LABELS, type PdfLabels } from './labels.js';
import { accentOf, type AccentKey } from '../types.js';
import { changeMinorOf, linesOfDocument } from '../payment-lines.js';
import { iqrTextOf, type IqrFacts } from '../iqr.js';

/**
 * MUT-640: what a document prints, as plain view data, the same for every style. A style decides where things go and
 * how big; never what they say. Everything comes from the issued record (its snapshots), never from the profile now.
 */


export type CopyMark = 'ORIGINAL' | 'COPY' | 'CERTIFIED_COPY' | 'DRAFT';

export interface PdfRenderOptions {
  mark: CopyMark;
  /** MUT-2800: what a certified copy is marked with, per language: the document's country's words. */
  certifiedWords?: Readonly<Record<'he' | 'ar' | 'en', string>> | undefined;
  /** The tax invoice a credit note credits or a receipt pays, by number (MUT-662: PR-0007 for a payment request). */
  originalNumber: number | string | null;
  /** The business's logo (PNG or JPEG), when it has one. */
  logo: Uint8Array | null;
  /** MUT-1618: the signature and stamp images the document's own snapshot names (loaded by the caller, like the logo). */
  signatureImage?: Uint8Array | null;
  stampImage?: Uint8Array | null;
  /** MUT-662: a payment request's cancellation number, printed on its later copies ("Cancelled · CX-0002"). MUT-1975: a quote's too. */
  cancelledAs?: number | null;
  /** MUT-1975: a quote's copy produced after its valid-until date (the profile's day) prints the expired mark. */
  expired?: boolean;
  /** MUT-1975: a document issued from a quote prints which (QT-0007) and, for a percent share, the percent. */
  fromQuote?: { number: string; percent: string | null } | null;
  /** MUT-2017 (ADR-673): what the iQR carries beyond the document (the software registration number); the QR prints only when the document was issued with one. */
  iqr?: IqrFacts;
}

export interface LabelValue {
  label: string;
  value: string;
}

export interface PdfLine {
  index: string;
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  exempt: boolean;
  /** MUT-2419: the line's own tax and rate, on a document with several rates the business set. */
  tax?: string;
  /** MUT-2143: a delivery-note line's unit as typed (empty when none); '' on every other line. */
  unit: string;
}

/**
 * MUT-1618 (ux.md §6): the signature area's data. A style draws it (MUT-1614); the model always carries it.
 * `digital` is the visible mark: signed on every copy that leaves, "not signed" on a draft or the setup preview.
 */
export interface PdfSignature {
  digital: { state: 'signed' | 'draft'; label: string; name: string; date: string };
  image: Buffer | null;
  signerName: string | null;
  stamp: Buffer | null;
  handLine: { label: string } | null;
  /** MUT-2143 (ADR-639): a delivery note's second hand line, for whoever receives the goods (our choice; the law asks only the issuer's). */
  receiverLine: { label: string } | null;
}

export interface PdfViewModel {
  language: DocumentLanguage;
  rtl: boolean;
  labels: PdfLabels;
  ink: string;
  /** MUT-1614: the accent the document prints in (its snapshot; else its ink, BLACK → graphite, BLUE → blue). */
  accent: AccentKey;
  /** MUT-2106 (ADR-700 d5): the page layout frozen at issue; null = each style's own (never customised, or issued before). */
  pageLayout: BrandPageLayout | null;
  title: string;
  /** D-PDF1: the Hebrew legal title on Arabic and English documents. */
  legalTitle: string | null;
  number: string;
  /** MUT-662 (D16): the framed line under a payment request's title ("not a tax invoice"), with its cancellation. */
  notice: string | null;
  mark: string;
  isDraft: boolean;
  logo: Buffer | null;
  signature: PdfSignature;
  issuer: { name: string; idLine: string | null; address: string | null; contact: string[] };
  customer: { name: string; attn: string | null; idLine: string | null; address: string | null } | null;
  /** Date, due date, allocation number, the original it refers to. */
  meta: LabelValue[];
  lines: PdfLine[];
  /** Subtotal, discount, net, VAT: shown above the grand total when they say something. */
  totals: LabelValue[];
  /** MUT-2143: null on a delivery note issued without prices (no totals at all). */
  grand: LabelValue | null;
  /** MUT-2143 (ADR-639): a delivery note: the lines carry a unit column, and its prices columns only when it has prices. */
  delivery: { pricesShown: boolean } | null;
  pricesIncludeVat: boolean;
  /** MUT-1867 (MUT-667): a foreign-currency document's shekel figures and the rate line, under the grand total; null in ILS. */
  shekel: { heading: string; rows: LabelValue[]; rate: string } | null;
  /** MUT-1867 (MUT-1866): the export legend (0% VAT, section 30(a)(5)) under the totals; null otherwise. */
  legend: string | null;
  payment: LabelValue[];
  /** MUT-1607: "pay by transfer to…", the snapshot's account on a tax invoice or payment request; null prints nothing. */
  transfer: { heading: string; rows: Array<LabelValue & { words: boolean }> } | null;
  notes: string | null;
  footer: string;
  /** MUT-2017 (ADR-673): the iQR JSON this document prints as a QR on page 1; null on a document issued without one. */
  iqr: string | null;
}

/** D-PDF4 + MUT-640 brief: the ink colours; nothing else is printed in colour. */
export const INKS = { BLACK: '#111111', BLUE: '#1B3A8C' } as const;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** MUT-1867: `exponent` decimals (JOD has three); two for every currency before. */
export function formatAmount(minor: bigint, exponent = 2): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const unit = 10n ** BigInt(exponent);
  const whole = (abs / unit).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '−' : ''}${whole}.${(abs % unit).toString().padStart(exponent, '0')}`;
}

/** MUT-1867: the sign each currency prints with; a currency without one prints its code. */
const CURRENCY_SIGNS: Readonly<Record<string, string>> = { ILS: '₪', USD: '$', EUR: '€' };
const EXPONENTS: Readonly<Record<string, number>> = { JOD: 3, BHD: 3, OMR: 3 };

export function exponentOf(currency: string): number {
  return EXPONENTS[currency] ?? 2;
}

/**
 * D-PDF4: the sign after the number in Hebrew and Arabic, before it in English (₪, and MUT-1867 $ and €); a code (JOD)
 * is set apart by a space. An ILS amount prints exactly as before.
 */
export function formatMoney(minor: bigint, language: DocumentLanguage, currency = 'ILS'): string {
  const sign = CURRENCY_SIGNS[currency] ?? currency;
  const gap = CURRENCY_SIGNS[currency] ? '' : ' ';
  const exponent = exponentOf(currency);
  if (language !== 'en') return `${formatAmount(minor, exponent)} ${sign}`;
  return minor < 0n ? `−${sign}${gap}${formatAmount(-minor, exponent)}` : `${sign}${gap}${formatAmount(minor, exponent)}`;
}

/** MUT-1867: a stored rate (8 decimals) as printed, 4 decimals, half up. */
export function formatRate(rate: string): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const scaled = BigInt(whole + fraction.padEnd(8, '0').slice(0, 8));
  const four = (scaled + 5_000n) / 10_000n;
  return `${four / 10_000n}.${(four % 10_000n).toString().padStart(4, '0')}`;
}

/** MUT-1867: a client's country in the document's language (Palestine by name, as the portal's list). */
export function countryName(code: string, language: DocumentLanguage): string {
  if (code === 'PS') return { he: 'פלסטין', ar: 'فلسطين', en: 'Palestine' }[language];
  try {
    return new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** D-PDF4: DD/MM/YYYY in every language. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function formatQuantity(milli: bigint): string {
  const whole = milli / 1000n;
  const fraction = (milli % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

const percent = (basisPoints: number) => (basisPoints % 100 === 0 ? `${basisPoints / 100}` : (basisPoints / 100).toFixed(2));

/** MUT-1607: the transfer block's rows from the document's own snapshot; missing parts are left out. Receipts never print one (Q6). */
function transferBlock(doc: IssuedDocumentRecord, language: DocumentLanguage, l: PdfLabels): PdfViewModel['transfer'] {
  const raw = doc.issuer['transfer'];
  if ((doc.docType !== 'TAX_INVOICE' && doc.docType !== 'PAYMENT_REQUEST') || typeof raw !== 'object' || raw === null) return null;
  const t = raw as Record<string, unknown>;
  const bankCode = str(t['bankCode']);
  const bank = (bankCode ? israeliBankByCode(bankCode)?.names[language] : undefined) ?? str(t['bankName']) ?? bankCode;
  const rows: Array<LabelValue & { words: boolean }> = [
    ...(bank ? [{ label: l.transfer.bank, value: bank, words: true }] : []),
    ...(str(t['branchCode']) ? [{ label: l.transfer.branch, value: str(t['branchCode']) as string, words: false }] : []),
    ...(str(t['accountNumber']) ? [{ label: l.transfer.account, value: str(t['accountNumber']) as string, words: false }] : []),
    ...(str(t['holderName']) ? [{ label: l.transfer.holder, value: str(t['holderName']) as string, words: true }] : []),
    ...(str(t['iban']) ? [{ label: l.transfer.iban, value: str(t['iban']) as string, words: false }] : []),
  ];
  return rows.length ? { heading: l.transfer.heading, rows } : null;
}

/** MUT-1867 (MUT-1866): the client's address, with their country when it is not the issuer's. */
function customerAddress(customer: Record<string, unknown>, issuerCountry: string, language: DocumentLanguage): string | null {
  const country = str(customer['country']);
  const abroad = country && country !== issuerCountry ? countryName(country, language) : null;
  return [str(customer['address']), abroad].filter(Boolean).join(', ') || null;
}

/** MUT-1867 (MUT-667, T10): net, VAT and total in shekels, then the rate (4 decimals), its source and its date. */
function shekelBlock(doc: IssuedDocumentRecord, l: PdfLabels, language: DocumentLanguage): PdfViewModel['shekel'] {
  if (doc.netBaseMinor == null || doc.vatBaseMinor == null || doc.grossBaseMinor == null || !doc.fxRate || !doc.fxRateDate) return null;
  const base = doc.baseCurrency ?? 'ILS';
  const shekels = (minor: bigint) => formatMoney(minor, language, base);
  const rows: LabelValue[] = [
    { label: l.fx.net, value: shekels(doc.netBaseMinor) },
    ...(doc.vatRateBasisPoints > 0 ? [{ label: l.fx.vatDue(percent(doc.vatRateBasisPoints)), value: shekels(doc.vatBaseMinor) }] : []),
    { label: l.fx.total, value: shekels(doc.grossBaseMinor) },
  ];
  const rateText = doc.fxRateSource === 'ISSUER' ? l.fx.rateIssuer : l.fx.rateOfficial;
  return { heading: l.fx.shekelEquivalent, rows, rate: rateText(formatRate(doc.fxRate), formatDate(doc.fxRateDate)) };
}

/** MUT-1618: from the document's own snapshot (a document from before MUT-1633 has none of the keys: digital mark only). */
function signatureBlock(doc: IssuedDocumentRecord, l: PdfLabels, options: PdfRenderOptions): PdfSignature {
  const issuer = doc.issuer;
  const image = options.signatureImage && str(issuer['signatureId']) ? Buffer.from(options.signatureImage) : null;
  const draft = options.mark === 'DRAFT';
  return {
    digital: { state: draft ? 'draft' : 'signed', label: draft ? l.draftUnsigned : l.digitallySigned, name: str(issuer['legalName']) ?? '', date: formatDate(doc.documentDate) },
    image,
    signerName: image ? str(issuer['signerName']) : null,
    stamp: options.stampImage && str(issuer['stampId']) ? Buffer.from(options.stampImage) : null,
    // MUT-2143: a delivery note always prints the issuer's line to sign (directives s.8) and one for the receiver.
    handLine: doc.docType === 'DELIVERY_NOTE' ? { label: l.issuerSignature } : issuer['signLine'] === true ? { label: l.signHere } : null,
    receiverLine: doc.docType === 'DELIVERY_NOTE' ? { label: l.receivedBy } : null,
  };
}

const LAYOUT_NUMBERS = ['marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'baseFontSize', 'lineHeight'] as const;
const LAYOUT_STRINGS = ['pageSize', 'bodyFont', 'headingFont', 'headingScale'] as const;

/** MUT-2106: the snapshot's `pageLayout`, whole, or null (absent or damaged: the document prints its style's own layout). */
export function snapshotPageLayout(raw: unknown): BrandPageLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!LAYOUT_NUMBERS.every((key) => typeof r[key] === 'number' && Number.isFinite(r[key])) || !LAYOUT_STRINGS.every((key) => typeof r[key] === 'string')) return null;
  if (r['pageSize'] !== 'A4' && r['pageSize'] !== 'LETTER') return null;
  return Object.fromEntries([...LAYOUT_NUMBERS, ...LAYOUT_STRINGS].map((key) => [key, r[key]])) as unknown as BrandPageLayout;
}

export function buildViewModel(doc: IssuedDocumentRecord, ink: string, options: PdfRenderOptions): PdfViewModel {
  const language: DocumentLanguage = (DOCUMENT_LANGUAGES as readonly string[]).includes(doc.language) ? (doc.language as DocumentLanguage) : 'he';
  const core = issuedUnderCore(doc.jurisdictionPackVersion);
  const taxName = core ? str(doc.issuer['taxName']) : null;
  const l = core ? coreLabels(language, taxName ?? '') : PDF_LABELS[language];
  const money = (minor: bigint) => formatMoney(minor, language, doc.currency);
  const exponent = exponentOf(doc.currency);
  const foreign = doc.baseCurrency != null && doc.currency !== doc.baseCurrency;
  const issuer = doc.issuer;
  const dealer = str(issuer['dealerType']) as keyof PdfLabels['issuerId'] | null;
  const customer = doc.customer;
  // MUT-1177: a walk-in buyer with no name is printed as the walk-in.
  const customerName = str(customer['name']) ?? (customer['walkIn'] === true ? l.walkIn : null);
  // MUT-1853 (Q5): a business abroad's number is printed after its country code ("DE 123456789").
  const homeCountry = str(issuer['country']) ?? HOME_COUNTRY;
  const customerTaxId = str(customer['taxId']);
  const customerCountry = str(customer['country']);
  const customerTax = customerTaxId && customerCountry && customerCountry !== homeCountry ? `${customerCountry} ${customerTaxId}` : customerTaxId;
  const meta: LabelValue[] = [{ label: l.date, value: formatDate(doc.documentDate) }];
  // MUT-1607: a document fact, printed with or without BUSINESS_DETAILS.
  if (doc.dueDate && (doc.docType === 'TAX_INVOICE' || doc.docType === 'PAYMENT_REQUEST')) meta.push({ label: l.due, value: formatDate(doc.dueDate) });
  // MUT-1975 (ADR-627): until when a quote stands.
  if (doc.docType === 'QUOTE' && doc.validUntil) meta.push({ label: l.validUntil, value: formatDate(doc.validUntil) });
  // MUT-2143 (ADR-639, Addendum 12): when the goods left, for the carrier's copy.
  if (doc.docType === 'DELIVERY_NOTE' && doc.exitTime) meta.push({ label: l.exitTime, value: doc.exitTime });
  // MUT-2056: the customer's own order number, when there is one.
  if (doc.customerOrderRef) meta.push({ label: l.customerOrderRef, value: doc.customerOrderRef });
  if (doc.allocationNumber) meta.push({ label: l.allocation, value: doc.allocationNumber });
  // MUT-725 (ADR-513 d4): the matter, as frozen in the customer snapshot at issue.
  const matter = str(customer['matter']);
  if (matter) meta.push({ label: l.matter, value: matter });
  // MUT-1975: «עפ״י הצעת מחיר QT-0007 · 50%»; never the outcome or the note (N7).
  if (options.fromQuote) meta.push({ label: l.perQuote, value: options.fromQuote.percent ? `${options.fromQuote.number} · ${options.fromQuote.percent}%` : options.fromQuote.number });
  if (options.originalNumber !== null) meta.push({ label: originalLabel(doc.docType, String(options.originalNumber), l), value: String(options.originalNumber) });
  const totals: LabelValue[] = [];
  const typed = doc.lines.map((line) => roundHalfUpDiv(line.quantityMilli * line.unitPriceMinor, 1000n) - line.discountMinor);
  if (doc.discountMinor > 0n) {
    // Review fix 3: an all-inclusive document shows its subtotal and discount as typed (VAT included), matching its
    // lines; otherwise both are before VAT, like the net below them.
    const allInclusive = doc.pricesIncludeVat && doc.lines.every((line) => line.pricesIncludeVat || line.vatRateBasisPoints === 0);
    const subtotal = allInclusive ? typed.reduce((sum, t) => sum + t, 0n) : doc.subtotalMinor;
    const discount = allInclusive ? subtotal - doc.grossMinor : doc.discountMinor;
    totals.push({ label: l.subtotal, value: money(subtotal) }, { label: l.discount, value: money(-discount) });
  }
  if (core) totals.push(...ownTaxRows(doc, taxName, l, money));
  else if (doc.vatRateBasisPoints > 0) {
    // Review fix 4: with VAT-exempt lines, the exempt and the taxable amounts are shown apart.
    const exemptNet = doc.lines.filter((line) => line.vatRateBasisPoints === 0).reduce((sum, line) => sum + line.netMinor, 0n);
    if (exemptNet > 0n) totals.push({ label: l.taxable, value: money(doc.netMinor - exemptNet) }, { label: l.exempt, value: money(exemptNet) });
    totals.push({ label: l.net, value: money(doc.netMinor) }, { label: l.vat(percent(doc.vatRateBasisPoints)), value: money(doc.vatMinor) });
  }
  // MUT-1322 (ADR-705): with withholding tax the grand total is the gross before it; the payment block says the rest.
  const withheld = doc.withheldMinor ?? 0n;
  const grandKind = withheld > 0n ? l.withholding.gross : doc.docType === 'CREDIT_NOTE' ? l.totalCredit : doc.docType === 'RECEIPT' ? l.received : doc.docType === 'PAYMENT_REQUEST' ? l.totalRequested : l.total;
  // MUT-1867: a foreign-currency total names its currency, so it is never read as the shekel figure.
  const grandLabel = foreign ? `${grandKind} (${doc.currency})` : grandKind;
  const cancelled = options.cancelledAs ? [`${CANCELLED_MARK[language]} · ${documentNumberLabel('CANCELLATION', options.cancelledAs)}`] : [];
  // MUT-2098: a quote has no notice line, only its expired (copy after valid-until) and cancelled marks. Never its conversions (N7).
  const notice =
    doc.docType === 'PAYMENT_REQUEST'
      ? [(packBefore(doc.jurisdictionPackVersion, TITLES_RENAMED_IN_PACK) ? LEGACY_PAYMENT_REQUEST_NOTICE : PAYMENT_REQUEST_NOTICE)[language], ...cancelled].join(' · ')
      : doc.docType === 'QUOTE'
        ? [...(options.expired ? [EXPIRED_MARK[language]] : []), ...cancelled].join(' · ') || null
        : doc.docType === 'DELIVERY_NOTE'
          ? [DELIVERY_NOTE_NOTICE[language], ...cancelled].join(' · ')
          : null;
  // MUT-2143: a delivery note prints prices only when it was issued with them; then a total, never VAT.
  const delivery = doc.docType === 'DELIVERY_NOTE' ? { pricesShown: doc.grossMinor > 0n } : null;
  const payment = [
    ...(withheld > 0n ? [{ label: l.withholding.withheld(percentText(doc.withholdingRateBp)), value: money(withheld) }, { label: l.withholding.net, value: money(doc.grossMinor - withheld) }] : []),
    ...paymentRows(doc, l, money),
  ];
  const ownRates = taxName ? ratesOfLines(doc) : [];
  return {
    language,
    rtl: language !== 'en',
    labels: l,
    ink,
    accent: accentOf(issuer['accent'], doc.ink, doc.style),
    pageLayout: snapshotPageLayout(issuer['pageLayout']),
    title: docTypeTitle(language, doc.docType, doc.jurisdictionPackVersion),
    legalTitle: language === 'he' || core ? null : docTypeTitle('he', doc.docType, doc.jurisdictionPackVersion),
    number: documentNumberLabel(doc.docType, doc.number),
    notice,
    mark: options.mark === 'ORIGINAL' ? l.original : options.mark === 'COPY' ? l.copy : options.mark === 'CERTIFIED_COPY' ? (options.certifiedWords?.[language] ?? l.copy) : l.draft,
    isDraft: options.mark === 'DRAFT',
    logo: options.logo ? Buffer.from(options.logo) : null,
    signature: signatureBlock(doc, l, options),
    issuer: {
      name: str(issuer['legalName']) ?? '',
      idLine: str(issuer['vatId']) ? `${dealer ? l.issuerId[dealer] : l.customerId} ${str(issuer['vatId'])}` : null,
      address: [str(issuer['address']), str(issuer['city'])].filter(Boolean).join(', ') || null,
      contact: [str(issuer['phone']), str(issuer['email']), str(issuer['website'])].filter((v): v is string => v !== null),
    },
    customer: customerName ? { name: customerName, attn: str(customer['contactName']) ? `${l.attn}: ${str(customer['contactName'])}` : null, idLine: customerTax ? `${l.customerId} ${customerTax}` : null, address: customerAddress(customer, homeCountry, language) } : null,
    meta,
    lines: doc.lines.map((line) => ({
      index: String(line.index),
      description: line.description,
      quantity: formatQuantity(line.quantityMilli),
      unitPrice: formatAmount(line.unitPriceMinor, exponent),
      // The line as typed: quantity × price less its own discount, in its own terms (VAT included or not).
      amount: formatAmount(typed[line.index - 1] ?? 0n, exponent),
      exempt: line.vatRateBasisPoints === 0 && doc.vatRateBasisPoints > 0,
      ...(ownRates.length > 1 ? { tax: l.vat(percent(line.vatRateBasisPoints)) } : {}),
      unit: line.unit ?? '',
    })),
    totals: delivery && !delivery.pricesShown ? [] : totals,
    grand: delivery && !delivery.pricesShown ? null : { label: grandLabel, value: money(doc.grossMinor) },
    delivery,
    pricesIncludeVat: doc.pricesIncludeVat,
    shekel: foreign ? shekelBlock(doc, l, language) : null,
    legend: doc.vatTreatment === 'ZERO_RATED_EXPORT' ? l.fx.exportLegend : null,
    payment,
    transfer: transferBlock(doc, language, l),
    notes: doc.notes,
    footer: l.footer,
    iqr: iqrTextOf(doc, options.iqr),
  };
}

/** The rates on a document's lines, highest first. */
const ratesOfLines = (doc: IssuedDocumentRecord): number[] => [...new Set(doc.lines.map((line) => line.vatRateBasisPoints))].sort((a, b) => b - a);

/** MUT-2419 (ADR-785): the tax the business set, one row per rate, 0 included; nothing when it charges none or the type carries none. */
function ownTaxRows(doc: IssuedDocumentRecord, taxName: string | null, l: PdfLabels, money: (minor: bigint) => string): LabelValue[] {
  if (!taxName || doc.docType === 'RECEIPT') return [];
  const taxAt = (rate: number) => doc.lines.reduce((sum, line) => (line.vatRateBasisPoints === rate ? sum + line.vatMinor : sum), 0n);
  return [{ label: l.net, value: money(doc.netMinor) }, ...ratesOfLines(doc).map((rate) => ({ label: l.vat(percent(rate)), value: money(taxAt(rate)) }))];
}

/**
 * How the document was paid. One line (every document before MUT-1481, and most after): method, the MUT-1443 cheque
 * (number, bank, branch, account, the date on it), reference, date; a card's last 4 and a cash line's tendered and change
 * when given. MUT-1481 (L7): several lines print one row each (method and its details, then its amount), then the change.
 */
function paymentRows(doc: IssuedDocumentRecord, l: PdfLabels, money: (minor: bigint) => string): LabelValue[] {
  const lines = linesOfDocument(doc);
  const change = lines.reduce((sum, line) => sum + changeMinorOf(line), 0n);
  const tendered = lines.find((line) => line.tenderedMinor !== null)?.tenderedMinor ?? null;
  const cashRows = tendered !== null ? [{ label: l.tendered, value: money(tendered) }, { label: l.change, value: money(change) }] : [];
  if (lines.length > 1) {
    const rows = lines.map((line) => ({ label: [l.method[line.method], ...lineDetails(line, l)].join(' · '), value: money(line.amountMinor) }));
    return [{ label: l.paymentHeading, value: formatDate(lines[0]!.receivedOn) }, ...rows, ...(change > 0n ? [{ label: l.change, value: money(change) }] : [])];
  }
  const line = lines[0];
  if (!line) return [];
  return [
    { label: l.paymentHeading, value: l.method[line.method] },
    // MUT-1443 (§5(ב)): a cheque's number, bank, branch, account and the date on it.
    ...(line.cheque
      ? [
          { label: l.cheque.number, value: line.cheque.number },
          { label: l.transfer.bank, value: line.cheque.bankCode },
          { label: l.transfer.branch, value: line.cheque.branch },
          { label: l.transfer.account, value: line.cheque.account },
          { label: l.cheque.maturityOn, value: formatDate(line.cheque.maturityOn) },
        ]
      : []),
    ...(line.cardLast4 ? [{ label: l.method.CARD, value: cardText(line) }] : []),
    ...cardDealRows(doc, l),
    ...(line.reference ? [{ label: l.reference, value: line.reference }] : []),
    { label: l.receivedOn, value: formatDate(line.receivedOn) },
    ...cashRows,
  ];
}

/** MUT-1273: the deal type the slip said, with the number of instalments when there are any. */
function cardDealRows(doc: IssuedDocumentRecord, l: PdfLabels): LabelValue[] {
  const card = doc.paymentDetails?.card;
  if (!card?.dealType) return [];
  return [{ label: l.cardDeal.heading, value: card.installments ? l.cardDeal.installments(card.installments) : l.cardDeal.types[card.dealType] }];
}

/** One line's details on a multi-line document: the cheque (number, bank/branch/account, its date), the card, the reference. */
function lineDetails(line: IssuedPaymentLine, l: PdfLabels): string[] {
  if (line.cheque) return [`${l.cheque.number} ${line.cheque.number}`, `${line.cheque.bankCode}/${line.cheque.branch}/${line.cheque.account}`, formatDate(line.cheque.maturityOn)];
  if (line.method === 'CARD' && (line.cardLast4 || line.cardIssuer)) return [cardText(line)];
  return line.reference ? [line.reference] : [];
}

function cardText(line: Pick<IssuedPaymentLine, 'cardLast4' | 'cardIssuer'>): string {
  return [line.cardIssuer, line.cardLast4 ? `••••${line.cardLast4}` : null].filter((v): v is string => !!v).join(' ');
}

/**
 * The line naming the document this one stands on: a credit note's tax invoice; a receipt's tax invoice (or payment
 * request); MUT-2167/2168 (ADR-642): a tax invoice's receipt, or its transaction invoice (numbered PR-…, `documentNumberLabel`);
 * MUT-2539 (ADR-763): the delivery note an invoice, payment request or invoice-receipt bills (numbered 200-…).
 */
function originalLabel(docType: IssuedDocumentRecord['docType'], number: string, l: Pick<PdfLabels, 'creditFor' | 'receiptFor' | 'forReceipt' | 'forTransactionInvoice' | 'forDeliveryNote'>): string {
  if (docType === 'CREDIT_NOTE') return l.creditFor;
  if (number.startsWith('200-')) return l.forDeliveryNote;
  if (docType === 'TAX_INVOICE') return number.startsWith('PR-') ? l.forTransactionInvoice : l.forReceipt;
  return l.receiptFor;
}
