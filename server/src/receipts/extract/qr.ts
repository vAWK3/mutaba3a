import type { ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import type { SuggestionField } from './merge.js';
import { parseIqr } from './qr-iqr.js';
import { parseTlvQr } from './qr-tlv.js';

/**
 * MUT-557 (D6): what a receipt's QR codes say. Each parser knows one payload format (an e-invoice standard) and returns
 * the fields it carries, or null when the payload is not its format. Fields from a QR are exact (confidence 1) and
 * win over the printed text's reading of the same field (MUT-490; the reader still never changes a stored field).
 * The Israeli allocation-number parser waits for real invoices that show the number in a QR (the bench had none);
 * ZATCA and JoFotara's TLV is registered (MUT-490), and the iQR JSON (MUT-2018).
 */
export type QrFields = Partial<Record<SuggestionField, string | number>>;
export type QrParser = (payload: string) => QrFields | null;

/** TLV first (a base64 TLV never starts with `{`); MUT-2018: the iQR JSON of iCount's convention and MTB3A's own documents. */
export const QR_PARSERS: readonly QrParser[] = [parseTlvQr, parseIqr];

/** The first parser's reading of each payload, the earlier payload winning a field. Pure; nothing it reads is logged. */
export function readQrFields(payloads: readonly string[], parsers: readonly QrParser[] = QR_PARSERS): Partial<ReceiptSuggestion> {
  const fields: Record<string, SuggestedField<string | number>> = {};
  for (const payload of payloads) {
    for (const parser of parsers) {
      const read = parser(payload);
      if (!read) continue;
      for (const [field, value] of Object.entries(read)) if (value !== undefined && !(field in fields)) fields[field] = { value, source: 'qr', confidence: 1 };
      break;
    }
  }
  return fields as Partial<ReceiptSuggestion>;
}
