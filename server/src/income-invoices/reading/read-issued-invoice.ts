import { readInvoiceNumber } from '../../issuing/external-reading.js';
import type { JurisdictionPack } from '../../jurisdictions/index.js';
import { isConfident, round2 } from '../../receipts/extract/confidence.js';
import { readReceipt } from '../../receipts/extract/extract.js';
import type { Reading } from '../../receipts/extract/fields.js';
import { orderedRows, pdfRows } from '../../receipts/extract/rows.js';
import type { Row } from '../../receipts/extract/types.js';
import type { OcrResult } from '../../receipts/ocr-client.js';
import type { SuggestedField, SuggestionSource } from '../../repositories/ports.js';
import { readDocType } from './doc-type.js';
import { readMarks } from './marks.js';
import { readDueDate } from './due-date.js';
import { readMoneyFields, type Amount } from './money-fields.js';
import { isBillToYou, readBilledTo } from './parties.js';
import type { IssuedInvoiceReading, ReadIssuedInvoiceOptions } from './types.js';

/**
 * MUT-507: what an invoice this business issued in its own POS or ERP says, for the person to confirm before it becomes
 * income. Built on the receipts reader (ADR-199: date, total, currency, VAT, the issuer; a QR's fields win, MUT-490)
 * and MUT-647's invoice-number reading, with no upload-day window (a business may move months of invoices in). Adds the
 * document's type, its due date, the net and VAT (the third derived from the two printed), who was billed, and the
 * seller check. Every field is `{value, source, confidence}` or null, never a guess. Pure: no I/O, nothing logged.
 */
export function readIssuedInvoice(ocr: OcrResult, options: ReadIssuedInvoiceOptions): IssuedInvoiceReading {
  const { suggestion } = readReceipt({ lines: ocr.lines, pdfText: ocr.pdfText ?? null, qr: ocr.qr ?? [] }, { readerVersion: options.readerVersion });
  const fromPdf = Boolean(ocr.pdfText?.trim());
  const rows = fromPdf && !ocr.lines.length ? pdfRows(ocr.pdfText ?? '') : orderedRows(ocr.lines);
  const source: SuggestionSource = fromPdf ? 'pdf-text' : 'ocr';
  const field = <T>(reading: Reading<T> | null): SuggestedField<T> | null => {
    const confidence = reading ? round2(reading.rule * reading.conf) : 0;
    return reading && isConfident(confidence) ? { value: reading.value, source, confidence } : null;
  };
  const documentDate = suggestion.date ?? null;
  const money = readMoneyFields({
    rows,
    source,
    currency: suggestion.currency ?? null,
    gross: suggestion.totalMinor ?? null,
    vat: suggestion.vatMinor ?? null,
    vatRate: suggestion.vatRateBasisPoints ?? null,
    standardRates: standardVatRates(options.pack, documentDate?.value ?? null),
  });
  const billedTo = readBilledTo(rows);
  const issuerName = suggestion.vendorName ?? null;
  const issuerRegistration = suggestion.registrationNo ?? null;

  return {
    readerVersion: options.readerVersion,
    number: suggestion.documentNumber ?? field(invoiceNumberOn(rows)),
    documentDate,
    dueDate: field(readDueDate(rows, documentDate?.value ?? null)),
    currency: suggestion.currency ?? null,
    netMinor: amountField(money.net),
    vatMinor: amountField(money.vat),
    grossMinor: amountField(money.gross),
    vatRateBasisPoints: money.vatRate && isConfident(money.vatRate.confidence) ? { value: money.vatRate.basisPoints, source: money.vatRate.source, confidence: round2(money.vatRate.confidence) } : null,
    docType: field(readDocType(rows)),
    billedTo: { name: field(billedTo.name), registrationNo: field(billedTo.registrationNo) },
    issuer: { name: issuerName, registrationNo: issuerRegistration },
    billToYou: isBillToYou({ rows, issuerName: issuerName?.value ?? null, issuerRegistration: issuerRegistration?.value ?? null, own: options.own }),
    rateUnusual: money.rateUnusual,
    ...readMarks(rows),
  };
}

function amountField(amount: Amount | null): SuggestedField<string> | null {
  return amount && isConfident(amount.confidence) ? { value: amount.minor.toString(), source: amount.source, confidence: round2(amount.confidence) } : null;
}

/** MUT-647's invoice-number words, when the receipts reader's document number read none: on the row that prints it. */
const RULE_INVOICE_NUMBER = 0.75;
function invoiceNumberOn(rows: readonly Row[]): Reading<string> | null {
  for (const row of rows) {
    const number = readInvoiceNumber(row.text);
    if (number) return { value: number, rule: RULE_INVOICE_NUMBER, conf: row.conf };
  }
  return null;
}

/**
 * The jurisdiction's standard VAT rate on the document date; with no date read, every standard rate it has had (a
 * rate that was standard once is not flagged when the date is unknown).
 */
export function standardVatRates(pack: Pick<JurisdictionPack, 'vat' | 'datedTables'>, documentDate: string | null): number[] {
  const { vat, datedTables } = pack;
  if (!vat.statutory) return [];
  if (documentDate) return [vat.rateOn(documentDate)];
  const starts = datedTables.find((table) => table.name === 'vat.standardRate')?.starts ?? [];
  return [...new Set(starts.map((start) => vat.rateOn(start)))];
}
