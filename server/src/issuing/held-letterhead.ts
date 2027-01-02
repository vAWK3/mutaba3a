import { DEFAULT_DOCUMENT_STYLE } from './types.js';

/** MUT-2898: the letterhead's style and signer of a business with no invoicing details yet, held as its contacts are (MUT-2791). */
export interface HeldLetterhead {
  documentStyle: string | null;
  signerName: string | null;
}

export const NO_LETTERHEAD: Readonly<HeldLetterhead> = Object.freeze({ documentStyle: null, signerName: null });

/** What the details are created with: a style other than the default, or a signer, the save sends wins. */
export function firstLetterhead(sent: { documentStyle: string; signerName: string | null }, held: HeldLetterhead): { documentStyle: string; signerName: string | null } {
  return {
    documentStyle: sent.documentStyle === DEFAULT_DOCUMENT_STYLE ? (held.documentStyle ?? sent.documentStyle) : sent.documentStyle,
    signerName: sent.signerName?.trim() ? sent.signerName : held.signerName,
  };
}
