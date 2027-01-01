import { foldForMatch } from './normalize.js';

/** MUT-591: a company's name, known by the legal form that ends it. Pure. */

const LEGAL_FORM = /(?:בע"מ|בעמ(?![\p{L}])|(?<![\p{L}])(?:ltd|limited|inc|llc|gmbh|pbc|plc)(?![\p{L}])\.?|(?<![\p{L}])(?:ش\.?م\.?م|ذ\.?م\.?م|م\.?خ\.?م)(?![\p{L}])\.?)/giu;
/** What separates a name from what is printed beside it. A comma before a legal form is part of the name. */
const SEPARATOR = /\s+[-–—]\s+|[|;•]|,(?!\s*(?:inc|llc|ltd|pbc|plc)(?![\p{L}]))/iu;
const MAX_LENGTH = 60;
const MAX_WORDS = 9;
const MIN_LETTERS = 2;
/** A document's title at the start of a line. */
const TITLE = /^(?:חשבונית|קבלה|tax invoice|invoice|فاتورة|الفاتورة)(?![\p{L}])/u;

/** The company named on `text`, ending at its legal form; null when none, or when what precedes the form is no name. */
export function companyIn(text: string): string | null {
  for (const piece of text.split(SEPARATOR)) {
    const form = [...piece.matchAll(LEGAL_FORM)].at(-1);
    if (!form) continue;
    const name = piece.slice(0, form.index + form[0].length).split(':').at(-1)!.replace(/^[\s*=\-_#.©)]+/, '').trim();
    const letters = name.replace(LEGAL_FORM, '').match(/\p{L}/gu)?.length ?? 0;
    if (letters >= MIN_LETTERS && name.length <= MAX_LENGTH && name.split(/\s+/).length <= MAX_WORDS) return name;
  }
  return null;
}

/**
 * A line that titles the document and, after a separator, names a company (`חשבונית חודשית - … בע"מ`): the issuer's
 * letterhead, which no bill-to block holds. `Invoice to Acme Ltd` is not one.
 */
export function isLetterhead(row: { text: string; folded: string }): boolean {
  const [title, ...rest] = row.text.split(SEPARATOR);
  return TITLE.test(foldForMatch(title!)) && companyIn(title!) === null && rest.some((piece) => companyIn(piece) !== null);
}
