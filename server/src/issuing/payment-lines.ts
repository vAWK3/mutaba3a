import type { CustomerKind, IssueDocumentInput, IssuedCardDetails, IssuedDocumentRecord, IssuedPaymentLine, IssuedPaymentLineInput } from '../repositories/ports.js';
import type { CashLimits } from '../jurisdictions/pack.js';

/**
 * MUT-1481 (ADR-534): how a receipt (400) or invoice-receipt (320) was paid, as lines. One module both stores, the
 * route, the uniform file and the PDF read, so a line means the same everywhere:
 *  - the lines add up to the document's gross, all in its currency; VAT stays on the document; MUT-1322 (ADR-705): with
 *    withholding they add up to gross − withheld, and the first line's Payment carries the withheld part;
 *  - each line is one Payment with the line's method;
 *  - change on cash (tendered − amount) is printed and returned, never money in, never in D120 or the ledger.
 */

/** The most lines one document takes (L2). */
export const PAYMENT_LINES_MAX = 24;

/** MUT-1273: the names a line keeps for the clearing company; the uniform file reads 1313 from them. */
const ACQUIRER_NAMES: Partial<Record<NonNullable<IssuedCardDetails['acquirer']>, string>> = { ISRACARD: 'Isracard', CAL: 'Cal', DINERS: 'Diners', AMEX: 'American Express', MAX: 'Max' };

function cardColumns(card: IssuedCardDetails | undefined): Pick<IssuedPaymentLineInput, 'cardLast4' | 'cardIssuer'> {
  return { cardLast4: card?.last4 ?? null, cardIssuer: (card?.acquirer && ACQUIRER_NAMES[card.acquirer]) || null };
}

/**
 * The lines an issue writes: the request's own, or one line for the gross from `payment` (every older caller). MUT-1322
 * (ADR-705): with withholding the lines are the money that came in, gross − withheld.
 */
export function lineInputsOf(input: Pick<IssueDocumentInput, 'payment' | 'paymentLines' | 'composed' | 'withheldMinor'>): IssuedPaymentLineInput[] {
  if (input.paymentLines && input.paymentLines.length > 0) return input.paymentLines;
  if (!input.payment) return [];
  const { method, reference, receivedOn, cheque, card } = input.payment;
  return [{ method, reference, receivedOn, cheque: cheque ?? null, ...cardColumns(card), tenderedMinor: null, amountMinor: input.composed.grossMinor - (input.withheldMinor ?? 0n) }];
}

/** The rows a document keeps: numbered from 0, each with the Payment (and cheque) the store linked it to. */
export function paymentLineRows(lines: readonly IssuedPaymentLineInput[], links: ReadonlyArray<{ paymentId: string | null; chequeId: string | null }>): IssuedPaymentLine[] {
  return lines.map((line, index) => ({
    index,
    method: line.method,
    amountMinor: line.amountMinor,
    receivedOn: line.receivedOn,
    reference: line.reference,
    cheque: line.cheque ? { ...line.cheque } : null,
    cardLast4: line.cardLast4,
    cardIssuer: line.cardIssuer,
    tenderedMinor: line.tenderedMinor,
    paymentId: links[index]?.paymentId ?? line.paymentId ?? null,
    chequeId: links[index]?.chequeId ?? line.chequeId ?? null,
  }));
}

/**
 * A document issued before MUT-1481 (or a signed-out record saved before it): the one line its `paymentDetails` says,
 * for its gross. The Postgres backfill writes exactly this row (migration 20261212160100).
 */
export function legacyPaymentLines(doc: Pick<IssuedDocumentRecord, 'paymentDetails' | 'grossMinor' | 'paymentId'> & Partial<Pick<IssuedDocumentRecord, 'withheldMinor'>>): IssuedPaymentLine[] {
  const p = doc.paymentDetails;
  if (!p) return [];
  // MUT-1322: the one line is the money; what was withheld at source is not.
  return [{ index: 0, method: p.method, amountMinor: doc.grossMinor - (doc.withheldMinor ?? 0n), receivedOn: p.receivedOn, reference: p.reference || null, cheque: p.cheque ? { ...p.cheque } : null, ...cardColumns(p.card), tenderedMinor: null, paymentId: doc.paymentId, chequeId: null }];
}

/** A document's lines as every reader takes them: its own, or (a record built without them) the one `paymentDetails` says. */
export function linesOfDocument(doc: Pick<IssuedDocumentRecord, 'paymentDetails' | 'grossMinor' | 'paymentId' | 'paymentLines'> & Partial<Pick<IssuedDocumentRecord, 'withheldMinor'>>): IssuedPaymentLine[] {
  // A record built by hand (a test, an older caller) may come without the field.
  const own = doc.paymentLines as IssuedPaymentLine[] | undefined;
  return own && own.length > 0 ? own : legacyPaymentLines(doc);
}

/** The `paymentDetails` mirror of a document's first line (older readers keep reading it). */
export function mirrorOf(line: IssuedPaymentLineInput | undefined): IssueDocumentInput['payment'] {
  if (!line) return null;
  return { method: line.method, reference: line.reference, receivedOn: line.receivedOn, ...(line.cheque ? { cheque: { ...line.cheque } } : {}) };
}

/** L4: the change given on a cash line; 0 on every other line. */
export function changeMinorOf(line: Pick<IssuedPaymentLine, 'method' | 'amountMinor' | 'tenderedMinor'>): bigint {
  return line.method === 'CASH' && line.tenderedMinor !== null ? line.tenderedMinor - line.amountMinor : 0n;
}

/** Every Payment a document stands on: its own `paymentId` and each line's. */
export function paymentIdsOf(doc: Pick<IssuedDocumentRecord, 'paymentId' | 'paymentLines'>): string[] {
  return [...new Set([doc.paymentId, ...doc.paymentLines.map((l) => l.paymentId)].filter((id): id is string => id !== null))];
}

/** L10: `document_issued.payment_lines`, a bucket. */
export function paymentLinesBucket(count: number): 'one' | 'two_to_three' | 'four_plus' {
  return count <= 1 ? 'one' : count <= 3 ? 'two_to_three' : 'four_plus';
}

export interface CashLimitWarning {
  code: 'CASH_OVER_LIMIT';
  limitMinor: bigint;
  currency: string;
}

/**
 * L5: warn, never block. The cash lines of one document above the pack's limit for the payer's kind (a walk-in, with no
 * customer, counts as a private person). A pack with no `cashLimits` never warns; nor does another currency.
 */
export function cashLimitWarning(limits: CashLimits | undefined, lines: ReadonlyArray<Pick<IssuedPaymentLineInput, 'method' | 'amountMinor'>>, payer: CustomerKind | null, currency: string): CashLimitWarning | null {
  if (!limits || limits.currency !== currency) return null;
  const cashMinor = lines.filter((l) => l.method === 'CASH').reduce((sum, l) => sum + l.amountMinor, 0n);
  const limitMinor = payer === 'BUSINESS' ? limits.businessMinor : limits.privatePersonMinor;
  return cashMinor > limitMinor ? { code: 'CASH_OVER_LIMIT', limitMinor, currency } : null;
}
