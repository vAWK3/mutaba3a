/**
 * MUT-1408 (epic MUT-1400): the one way the desk and the send flow's Who step fold text and numbers before they compare
 * them, so a search finds a client whichever spelling the person types. The test vectors in `search-fold.vectors.json`
 * are the contract: the Flutter folder (MUT-1438, `lib/domain/text/search_fold.dart`) runs the same file.
 *
 * Text: case folded; Arabic tashkeel and tatweel dropped; أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي; Hebrew niqqud and
 * cantillation dropped, final letters ך ם ן ף ץ → כ מ נ פ צ, geresh and gershayim dropped; Arabic-Indic and
 * Persian digits → 0-9; runs of space collapse to one. Numbers: only the digits remain (spaces, dashes, dots and
 * slashes go), leading zeros dropped.
 */

const ARABIC_MARKS = /[ً-ٰٟـ]/g;
const HEBREW_MARKS = /[֑-ׇ]/g;
const QUOTES = /[׳״'"`´‘’“”]/g;
const LETTERS: Readonly<Record<string, string>> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ة: 'ه',
  ى: 'ي',
  ؤ: 'و',
  ئ: 'ي',
  ך: 'כ',
  ם: 'מ',
  ן: 'נ',
  ף: 'פ',
  ץ: 'צ',
};
const LETTER_CLASS = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g');
const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;
const ASCII_ZERO = 0x30;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits as 0-9. */
export function asciiDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return String.fromCharCode(ASCII_ZERO + (code >= PERSIAN_ZERO ? code - PERSIAN_ZERO : code - ARABIC_INDIC_ZERO));
  });
}

/** Text as it is compared: see the file's header. */
export function foldText(input: string): string {
  return asciiDigits(input)
    .normalize('NFKC')
    .replace(ARABIC_MARKS, '')
    .replace(HEBREW_MARKS, '')
    .replace(QUOTES, '')
    .replace(LETTER_CLASS, (ch) => LETTERS[ch] ?? ch)
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** A number as it is compared: its digits only, without leading zeros ("" for none). */
export function foldNumber(input: string): string {
  return asciiDigits(input)
    .replace(/\D/g, '')
    .replace(/^0+/, '');
}

/** The digits of what the person typed when it is a number (digits with spaces, dashes, dots, slashes or a leading +), else null. */
export function numberQueryOf(input: string): string | null {
  const ascii = asciiDigits(input).trim();
  return /^\+?[\d\s\-./]+$/.test(ascii) ? ascii.replace(/\D/g, '') : null;
}

/** An Israeli phone as its national digits: +972 50 123 4567, 00972… and 050… all read 0501234567. */
export function phoneDigits(input: string): string {
  const digits = asciiDigits(input).replace(/\D/g, '');
  if (digits.startsWith('00972')) return `0${digits.slice(5)}`;
  if (digits.startsWith('972')) return `0${digits.slice(3)}`;
  return digits;
}
