import { ARABIC_LOCALE, type IsoDate } from '../../dates.js';
import { docTypeName, type DocumentLanguage } from '../../issuing/labels.js';
import { coreVersionOf } from '../../jurisdictions/core.js';
import { coreLabels, PDF_LABELS } from '../../issuing/pdf/labels.js';
import { countryName, INKS } from '../../issuing/pdf/model.js';
import { accentOf, ACCENTS } from '../../issuing/types.js';
import { currencyExponent, type Currency } from '../../money.js';
import type { CustomerRecord, IssuerDetailsRecord } from '../../repositories/ports.js';
import type { StatementLine, StatementPage, StatementView } from '../build.js';
import { NO_TAGS, type StatementLineTags } from '../tags.js';
import { israeliBankByCode } from '../../banking/israeli-banks.js';
import type { StatementChequeRef } from '../cheque-refs.js';
import { CURRENCY_SIGNS, STATEMENT_LABELS, type StatementLabels } from './labels.js';

/**
 * MUT-665: what a client statement prints, as plain view data. Every figure comes from `buildStatement`'s page (the
 * ledger card's own build), so the PDF matches the card by construction (AC1). The layouts decide where things go,
 * never what they say. Pure: no store, no clock (the caller passes the print time).
 */

export const STATEMENT_LAYOUTS = ['CLIENT', 'ACCOUNTANT'] as const;
export type StatementLayout = (typeof STATEMENT_LAYOUTS)[number];

export interface StatementPdfLine {
  date: string;
  entryNo: string;
  movement: string;
  /** "Tax invoice 1044" (client layout); "—" when the line has no document. */
  document: string;
  docType: string;
  docNo: string;
  due: string;
  debit: string;
  credit: string;
  balance: string;
}

export interface StatementPdfModel {
  layout: StatementLayout;
  language: DocumentLanguage;
  rtl: boolean;
  ink: string;
  labels: StatementLabels;
  business: { name: string; idLine: string | null; address: string | null; contact: string[] };
  /** MUT-646: the business's current logo; null prints the name as type, larger (AC2). */
  logo: Buffer | null;
  client: { name: string; idLine: string | null; address: string | null };
  /** MUT-1972 (DOCUMENT_LOOK_V2): the invoice look's accent, and the rest of the client's details; null prints as before. */
  look: { accent: string; client: { attn: string | null; country: string | null; contact: string[] } } | null;
  period: string;
  currencyLine: string;
  /** The currency's sign, for the running header. */
  sign: string;
  issued: string;
  printed: string;
  opening: string;
  /** The opening row's date: the period's first day, or the first line's when there is no `from`. */
  openingDate: string;
  lines: StatementPdfLine[];
  totals: { debit: string; credit: string; closing: string };
  closingLabel: string;
  /** The closing balance with its sign, as the framed box shows it (always positive: "in credit" says the direction). */
  closingAmount: string;
  /** Client layout only; never on the accountant layout or the public PDF. */
  note: string | null;
  /** Accountant layout only: the live link the QR opens; null hides the QR block (Basel, 2026-11-29). */
  qrUrl: string | null;
}

export interface StatementPdfInput {
  layout: StatementLayout;
  language: DocumentLanguage;
  currency: Currency;
  view: StatementView;
  page: StatementPage;
  tags?: ReadonlyMap<string, StatementLineTags> | undefined;
  /** MUT-1830: the cheque of each bounced-cheque reversal line, by line id. */
  cheques?: ReadonlyMap<string, StatementChequeRef> | undefined;
  customer: CustomerRecord;
  organizationName: string;
  issuer: IssuerDetailsRecord | null;
  logo: Uint8Array | null;
  note: string | null;
  qrUrl: string | null;
  printedAt: Date;
  /** MUT-1972: print on the invoice look (DOCUMENT_LOOK_V2). */
  lookV2?: boolean | undefined;
}

const LOCALES: Record<DocumentLanguage, string> = { ar: ARABIC_LOCALE, he: 'he-IL', en: 'en-GB' };

/** Grouped with commas, the currency's own decimals, a true minus sign. */
export function displayAmount(minor: bigint, currency: Currency): string {
  const exponent = currencyExponent(currency);
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor).toString().padStart(exponent + 1, '0');
  const whole = digits.slice(0, digits.length - exponent).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = exponent > 0 ? `.${digits.slice(digits.length - exponent)}` : '';
  return `${negative ? '−' : ''}${whole}${fraction}`;
}

/** D-PDF4: the sign after the number in Hebrew and Arabic, before it in English. */
export function withSign(minor: bigint, currency: Currency, language: DocumentLanguage): string {
  const amount = displayAmount(minor, currency);
  return language === 'en' ? `${CURRENCY_SIGNS[currency]}${amount}` : `${amount} ${CURRENCY_SIGNS[currency]}`;
}

/** D-PDF4: DD/MM/YYYY in every language. */
export function shortDate(iso: IsoDate): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** "1 تشرين الأول 2026": Arabic names months the Levantine way through ARABIC_LOCALE (MUT-587), Latin digits. */
export function longDate(iso: IsoDate, language: DocumentLanguage): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALES[language], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}

export function monthName(isoMonth: string, language: DocumentLanguage): string {
  const [y, m] = isoMonth.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALES[language], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, m! - 1, 1)));
}

/** The print time in the organization's timezone, "DD/MM/YYYY HH:mm", 24-hour. */
export function printedAt(at: Date, timezone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function movementOf(line: StatementLine, l: StatementLabels, language: DocumentLanguage, layout: StatementLayout, cheque: StatementChequeRef | null): string {
  switch (line.kind) {
    case 'CHARGE': {
      const title = line.receivable?.title?.trim();
      if (title) return title;
      const origin = line.origin;
      if (origin?.type === 'INSTALLMENT') return l.installment(origin.position, origin.of);
      if (origin?.type === 'RETAINER_CHARGE') return l.retainer(monthName(origin.serviceMonth, language));
      if (origin?.type === 'CONTINGENCY_FEE') return l.contingencyFee;
      if (origin?.type === 'ADJUSTMENT' && origin.title?.trim()) return origin.title.trim();
      return l.charge;
    }
    case 'CREDIT':
      return line.credit?.reason?.trim() || l.credit;
    case 'PAYMENT': {
      const p = line.payment!;
      const method = PDF_LABELS[language].method[p.method];
      // The accountant's copy carries the bank or cheque reference; the client's stays short.
      return layout === 'ACCOUNTANT' && p.reference?.trim() ? `${l.payment} · ${method} ${p.reference.trim()}` : `${l.payment} · ${method}`;
    }
    case 'PAYMENT_REVERSAL': {
      if (line.payment?.reversalReasonCode !== 'CHEQUE_BOUNCED') return l.reversal;
      if (!cheque) return l.chequeBounced;
      const bank = cheque.bankName?.trim() || israeliBankByCode(cheque.bankCode)?.names[language] || cheque.bankCode;
      return `${l.chequeBounced} ${cheque.number} · ${bank}`;
    }
    case 'REFUND':
      return l.refund;
  }
}

function pdfLine(line: StatementLine, tags: StatementLineTags, input: StatementPdfInput): StatementPdfLine {
  const { language, currency, layout } = input;
  const l = STATEMENT_LABELS[language];
  const doc = tags.documents[0] ?? null;
  const amount = (minor: bigint) => (minor === 0n ? '' : displayAmount(minor, currency));
  return {
    date: shortDate(line.date),
    entryNo: line.number ?? '',
    movement: movementOf(line, l, language, layout, input.cheques?.get(line.id) ?? null),
    document: doc ? `${docTypeName(language, doc.docType, coreVersionOf(input.issuer))} ${doc.number}` : '—',
    docType: doc ? docTypeName(language, doc.docType, coreVersionOf(input.issuer)) : '—',
    docNo: doc ? doc.number : '—',
    due: line.kind === 'CHARGE' && line.receivable ? shortDate(line.receivable.dueDate) : '',
    debit: amount(line.debitMinor),
    credit: amount(line.creditMinor),
    balance: displayAmount(line.runningMinor, currency),
  };
}

/** How a tax number is named on the page: a business under the core rules has no country's name for it. */
const numberLabels = (issuer: StatementPdfInput['issuer'], language: DocumentLanguage) => (coreVersionOf(issuer) ? coreLabels(language, '') : PDF_LABELS[language]);

export function businessOf(input: Pick<StatementPdfInput, 'issuer' | 'language' | 'organizationName'>): StatementPdfModel['business'] {
  const { issuer, language } = input;
  if (!issuer) return { name: input.organizationName, idLine: null, address: null, contact: [] };
  const labels = numberLabels(issuer, language);
  const dealer = labels.issuerId[issuer.dealerType] ?? labels.customerId;
  return {
    name: issuer.legalName.trim() || input.organizationName,
    idLine: issuer.vatId.trim() ? `${dealer} ${issuer.vatId.trim()}` : null,
    address: [issuer.address, issuer.city].map((v) => v?.trim()).filter(Boolean).join(', ') || null,
    contact: [issuer.phone, issuer.email, issuer.website].map((v) => v?.trim() ?? '').filter((v) => v !== ''),
  };
}

function lookOf(input: StatementPdfInput): NonNullable<StatementPdfModel['look']> {
  const { issuer, customer, language } = input;
  const contactName = customer.contactName?.trim();
  const country = customer.country?.trim();
  return {
    accent: ACCENTS[accentOf(issuer?.accent, issuer?.ink, issuer?.documentStyle ?? 'PROFESSIONAL')].main,
    client: {
      attn: contactName ? `${PDF_LABELS[language].attn}: ${contactName}` : null,
      country: country ? countryName(country, language) : null,
      contact: [customer.email, customer.phone].map((v) => v?.trim() ?? '').filter((v) => v !== ''),
    },
  };
}

export function statementViewModel(input: StatementPdfInput): StatementPdfModel {
  const { language, currency, view, page, layout } = input;
  const l = STATEMENT_LABELS[language];
  const lines = page.lines.map((line) => pdfLine(line, input.tags?.get(line.id) ?? NO_TAGS, input));
  const last = view.to ?? view.asOf;
  const first = view.from ?? page.lines[0]?.date ?? last;
  const customerId = input.customer.taxId?.trim();
  const closing = page.closingMinor;
  return {
    layout,
    language,
    rtl: language !== 'en',
    ink: input.issuer?.ink === 'BLUE' ? INKS.BLUE : INKS.BLACK,
    labels: l,
    business: businessOf(input),
    logo: input.logo ? Buffer.from(input.logo) : null,
    look: input.lookV2 ? lookOf(input) : null,
    client: { name: input.customer.name, idLine: customerId ? `${numberLabels(input.issuer, language).customerId} ${customerId}` : null, address: input.customer.address?.trim() || null },
    period: view.from === null && view.to === null ? `${l.allMovements} · ${longDate(last, language)}` : `${longDate(first, language)} – ${longDate(last, language)}`,
    currencyLine: l.currency(l.currencies[currency]),
    sign: CURRENCY_SIGNS[currency],
    issued: l.issued(longDate(view.asOf, language)),
    printed: l.printed(printedAt(input.printedAt, view.timezone)),
    opening: displayAmount(page.openingMinor, currency),
    openingDate: shortDate(first),
    lines,
    totals: { debit: displayAmount(page.totals.debitMinor, currency), credit: displayAmount(page.totals.creditMinor, currency), closing: displayAmount(closing, currency) },
    closingLabel: closing < 0n ? l.inCreditAsOf(longDate(last, language)) : l.owedAsOf(longDate(last, language)),
    closingAmount: withSign(closing < 0n ? -closing : closing, currency, language),
    note: layout === 'CLIENT' && input.note?.trim() ? input.note.trim() : null,
    qrUrl: layout === 'ACCOUNTANT' ? input.qrUrl : null,
  };
}
