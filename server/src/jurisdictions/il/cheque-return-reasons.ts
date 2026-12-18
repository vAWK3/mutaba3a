import list from './cheque-return-reasons.json' with { type: 'json' };

/**
 * MUT-2057 (epic MUT-2005): why an Israeli bank returns a cheque: the Bank of Israel Clearing House's appendix 305,
 * section A (cheque refusal codes). Data, not code: the list is a bank-clearing document that changes, so the file
 * carries its `source` and `versionDate`, and another jurisdiction brings its own list through its pack. The Hebrew
 * labels are the appendix's; the Arabic and English ones are drafts waiting for the Review Desk.
 */
export interface ChequeReturnReason {
  readonly code: string;
  readonly he: string;
  readonly en: string;
  readonly ar: string;
  /** Shown first on the sheet; the rest sit under "More reasons". */
  readonly common: boolean;
  /** Bank-to-bank technicalities: kept in the data, never offered on the sheet. */
  readonly hidden: boolean;
}

export interface ChequeReturnReasonList {
  readonly source: string;
  readonly sourceUrl: string;
  readonly versionDate: string;
  readonly reasons: readonly ChequeReturnReason[];
}

export const IL_CHEQUE_RETURN_REASONS: ChequeReturnReasonList = list as ChequeReturnReasonList;

/** The free-text choice: any reason outside the list; it needs a note. */
export const CHEQUE_RETURN_REASON_OTHER = 'OTHER';
