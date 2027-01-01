import type { ReceiptSuggestion, SuggestedField, SuggestionSource } from '../../repositories/ports.js';
import { buyerOf, normalizeIdentifier } from './buyer.js';
import { isConfident, round2 } from './confidence.js';
import { exponentOf, inferFromDecimals, readCurrency, readUnsupportedCurrency } from './currency.js';
import { dateWindow, readDate } from './dates.js';
import { classifyDocumentKind } from './document-kind.js';
import { readReferencedNumber } from './referenced-number.js';
import { readDocumentNumber, readOrderNumber, readPaymentNumber } from './docno.js';
import { readPayment } from './payment.js';
import { readAllocationNumber, readEmail, readIssuer, readPhone, readRegistration, readVendor } from './fields.js';
import { MONEY_GROUP } from './merge.js';
import { readQrFields, type QrParser } from './qr.js';
import { orderedRows, pdfRows } from './rows.js';
import { readTime } from './time.js';
import { readTransfer, TRANSFER_RULE } from './transfer.js';
import { knownVatRates, readMoney } from './total.js';
import type { ExtractInput } from './types.js';

export { isConfident, MIN_FIELD_CONFIDENCE } from './confidence.js';

export interface ExtractOptions {
  readerVersion: string;
  /** MUT-514 (D1): the upload day (YYYY-MM-DD). A date outside [receivedOn − 2 years, receivedOn + 1 day] is a misread. */
  receivedOn?: string | undefined;
  /** MUT-514 (D6): the organization's own phone and ID numbers, learned from earlier receipts' bill-to blocks. */
  buyerIds?: readonly string[] | undefined;
  /** MUT-540 (D8): a lone card slip may be the total. On unless false; only the benchmark turns it off. */
  loneCardSlip?: boolean | undefined;
  /** MUT-557 (D6): the QR parsers to try; the registry's unless given (tests). */
  qrParsers?: readonly QrParser[] | undefined;
  /** MUT-1576: the profile's own names: a transfer to one of them is money received. */
  ownNames?: readonly string[] | undefined;
}

/**
 * MUT-514 (D6, D10): a read, with the numbers the reader keeps for the organization's buyer memory, digits only: the
 * ones in this receipt's bill-to blocks, and the ones it filled as the vendor's. Never in the API or a log.
 */
export interface ReceiptReading {
  suggestion: ReceiptSuggestion;
  buyerIdentifiers: string[];
  vendorIdentifiers: string[];
}

/**
 * MUT-441: what a receipt says, from its PDF text layer when it has one (placed on the page, MUT-590), else its OCR lines: date, total, currency,
 * VAT and its rate, the vendor's name, registration no., phone and email, an Israeli allocation number (MUT-557), the printed time and the document's own number (MUT-1059). Pure: no I/O, and nothing it reads is logged.
 * Money is minor units of the currency read (two decimals assumed when none is). Fields under the threshold are absent.
 */
export function extractReceipt(input: ExtractInput, options: ExtractOptions): ReceiptSuggestion {
  return readReceipt(input, options).suggestion;
}

/** `extractReceipt`, with the buyer and vendor numbers the read job keeps (MUT-514). */
export function readReceipt(input: ExtractInput, options: ExtractOptions): ReceiptReading {
  const fromPdf = Boolean(input.pdfText?.trim());
  // MUT-590: a text layer placed on the page comes as lines, and is read by position like OCR boxes; without places
  // (a cap, a pdfium error, an older reader) it is read line by line.
  const lines = input.lines ?? [];
  const rows = fromPdf && !lines.length ? pdfRows(input.pdfText ?? '') : orderedRows(lines);
  const source: SuggestionSource = fromPdf ? 'pdf-text' : 'ocr';
  const field = <T>(value: T, rule: number, conf: number): SuggestedField<T> | undefined => {
    const confidence = round2(rule * conf);
    return isConfident(confidence) ? { value, source, confidence } : undefined;
  };

  // The currency sets the money's scale, and the total's row is where it is most often printed: read the total once
  // without a scale to find that row, then read the money again in the currency's own.
  const moneyOptions = { loneCardSlip: options.loneCardSlip };
  const totalRow = readMoney(rows, null, [], moneyOptions).total?.row ?? null;
  const currency = readCurrency(rows, totalRow) ?? inferFromDecimals(rows);
  // MUT-633: a currency MTB3A doesn't take is said, never left to a fallback to the profile's currency.
  const unsupported = currency ? null : readUnsupportedCurrency(rows);
  const money = readMoney(rows, exponentOf(currency), knownVatRates(currency?.code ?? null), moneyOptions);
  const date = readDate(rows, dateWindow(options.receivedOn));
  const buyer = buyerOf(rows, options.buyerIds);
  // MUT-591: a vendor's software prints its legal name; a photographed shop receipt is headed by its sign.
  const vendor = fromPdf ? readIssuer(rows, buyer, options.ownNames ?? []) : readVendor(rows, buyer);
  const registration = readRegistration(rows, buyer, vendor?.value ?? null);
  const phone = readPhone(rows, buyer);
  const email = readEmail(rows, buyer);
  const allocationNumber = readAllocationNumber(rows);
  // MUT-1059: the time only beside a date that was read (a receipt printing only a date stays date-only), and the document's own number.
  const time = date ? readTime(rows, date.iso) : null;
  const documentNumber = readDocumentNumber(rows);
  // MUT-2764: the order's and the payment's numbers, never the document's own.
  const orderNumber = readOrderNumber(rows);
  const paymentNumber = readPaymentNumber(rows);
  // MUT-1421: what kind of document it is, from its title.
  const documentKind = classifyDocumentKind(rows);
  // MUT-1799: a credit note also says which invoice it corrects (a match aid only).
  const referenced = documentKind?.value === 'CREDIT_NOTE' ? readReferencedNumber(rows) : null;

  // MUT-1792: how it was paid, from the payments table.
  const payment = readPayment(rows, dateWindow(options.receivedOn));

  const suggestion: ReceiptSuggestion = {
    readerVersion: options.readerVersion,
    date: date ? field(date.iso, date.rule, date.conf) : undefined,
    totalMinor: money.total ? field(money.total.minor.toString(), money.total.rule, money.total.conf) : undefined,
    currency: currency ? field(currency.code, currency.rule, currency.conf) : undefined,
    unsupportedCurrency: unsupported ? field(unsupported.code, unsupported.rule, unsupported.conf) : undefined,
    vatMinor: money.vat ? field(money.vat.minor.toString(), money.vat.rule, money.vat.conf) : undefined,
    vatRateBasisPoints: money.vatRate ? field(money.vatRate.basisPoints, money.vatRate.rule, money.vatRate.conf) : undefined,
    vendorName: vendor ? field(vendor.value, vendor.rule, vendor.conf) : undefined,
    registrationNo: registration ? field(registration.value, registration.rule, registration.conf) : undefined,
    phone: phone ? field(phone.value, phone.rule, phone.conf) : undefined,
    email: email ? field(email.value, email.rule, email.conf) : undefined,
    allocationNumber: allocationNumber ? field(allocationNumber.value, allocationNumber.rule, allocationNumber.conf) : undefined,
    time: time ? field(time.value, time.rule, time.conf) : undefined,
    documentNumber: documentNumber ? field(documentNumber.value, documentNumber.rule, documentNumber.conf) : undefined,
    referencedNumber: referenced ? field(referenced.value, referenced.rule, referenced.conf) : undefined,
    orderNumber: orderNumber ? field(orderNumber.value, orderNumber.rule, orderNumber.conf) : undefined,
    paymentNumber: paymentNumber ? field(paymentNumber.value, paymentNumber.rule, paymentNumber.conf) : undefined,
    paidWith: payment.method ? field(payment.method.value, payment.method.rule, payment.method.conf) : undefined,
    cardTail: payment.cardTail ? field(payment.cardTail.value, payment.cardTail.rule, payment.cardTail.conf) : undefined,
    paymentDate: payment.date ? field(payment.date.value, payment.date.rule, payment.date.conf) : undefined,
    documentKind: documentKind ? field<Exclude<typeof documentKind.value, 'OTHER'>>(documentKind.value as Exclude<typeof documentKind.value, 'OTHER'>, documentKind.rule, documentKind.conf) : undefined,
  };
  // MUT-1576: a bank transfer confirmation is read by its own labels; the bank is never the supplier.
  const transfer = readTransfer(rows, { window: dateWindow(options.receivedOn), ownNames: options.ownNames });
  if (transfer) {
    const { payee, amount, currency: money, date: on, blank } = transfer;
    const taken = !blank;
    const asRead: ReceiptSuggestion = {
      readerVersion: options.readerVersion,
      transfer: true,
      ...(blank ? { transferNotSpent: true } : {}),
      date: on ? field(on.iso, TRANSFER_RULE, on.conf) : undefined,
      vendorName: taken && payee ? field(payee.value, TRANSFER_RULE, payee.conf) : undefined,
      totalMinor: taken && amount ? field(amount.minor.toString(), TRANSFER_RULE, amount.conf) : undefined,
      currency: taken && money ? field(money.code, TRANSFER_RULE, money.conf) : undefined,
      paidWith: taken ? field('BANK' as const, TRANSFER_RULE, 1) : undefined,
    };
    // Both sides print account and ID numbers: none is kept.
    return { suggestion: Object.fromEntries(Object.entries(asRead).filter(([, v]) => v !== undefined)) as unknown as ReceiptSuggestion, buyerIdentifiers: [], vendorIdentifiers: [] };
  }
  const read = Object.fromEntries(Object.entries(suggestion).filter(([, v]) => v !== undefined));
  // MUT-490: a QR's exact fields win over the printed text's reading of the same field. A QR money reading replaces the
  // printed money group whole, so no currency or VAT rate from the text stays beside a total it doesn't describe.
  const qr = readQrFields(input.qr ?? [], options.qrParsers);
  const printed = Object.keys(qr).some((field) => (MONEY_GROUP as readonly string[]).includes(field)) ? withoutMoneyGroup(read) : read;
  const filled = { ...printed, ...qr } as unknown as ReceiptSuggestion;
  // MUT-633: a QR that names the currency settles it; the printed text's "unsupported" note no longer applies.
  if (filled.currency) delete filled.unsupportedCurrency;
  return { suggestion: filled, buyerIdentifiers: buyer.ownIdentifiers, vendorIdentifiers: vendorIdentifiersOf(rows, vendor?.value ?? null) };
}

function withoutMoneyGroup(read: Partial<ReceiptSuggestion>): Partial<ReceiptSuggestion> {
  return Object.fromEntries(Object.entries(read).filter(([field]) => !(MONEY_GROUP as readonly string[]).includes(field)));
}

/**
 * R9: the numbers this receipt shows as the vendor's outside its own bill-to blocks, read without the learned buyer
 * numbers: a number a misfired block once taught is still seen as a vendor's here, so the memory unlearns it. MUT-630:
 * never an email: an e-receipt printing the buyer's email unlabelled would unlearn it (a vendor email hidden this way
 * is left empty, not wrong).
 */
function vendorIdentifiersOf(rows: Parameters<typeof buyerOf>[0], issuer: string | null): string[] {
  const ownBlocks = buyerOf(rows);
  return [readRegistration(rows, ownBlocks, issuer), readPhone(rows, ownBlocks)].flatMap((r) => (r && isConfident(r.rule * r.conf) ? [normalizeIdentifier(r.value)] : []));
}
