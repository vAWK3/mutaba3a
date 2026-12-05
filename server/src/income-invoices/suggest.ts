import type { IncomeInvoiceRecord, IncomeInvoiceSuggestion, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-507: what to do with an inbox item, and up to 5 entries it could be attached to or settle (plan: Matching).
 * Computed when a read finishes and stored on the item; `GET /v1/income-invoices/{id}` computes it again.
 * Slice 4 implements it; until then nothing is suggested.
 */
export type SuggestionFor = (store: LedgerStore, item: IncomeInvoiceRecord, today: string) => Promise<IncomeInvoiceSuggestion | null>;

export const suggestionFor: SuggestionFor = async () => null;
