import { RECEIPT_DOCUMENT_KINDS, type ReceiptDocumentKind, type ReceiptSuggestion } from '../repositories/ports.js';

/**
 * MUT-1421: the reader's document kind, from a suggestion, as the column holds it. Only a closed kind the reader was sure
 * of (the suggestion keeps nothing under MIN_FIELD_CONFIDENCE) and never OTHER: "no chip shown" is a null column.
 */
export function readerKindOf(suggested: Pick<ReceiptSuggestion, 'documentKind'> | null | undefined): ReceiptDocumentKind | null {
  // The suggestion's type already excludes OTHER; a stored JSON from elsewhere is checked against the closed set.
  const value: string | undefined = suggested?.documentKind?.value;
  return value && value !== 'OTHER' && (RECEIPT_DOCUMENT_KINDS as readonly string[]).includes(value) ? (value as ReceiptDocumentKind) : null;
}
