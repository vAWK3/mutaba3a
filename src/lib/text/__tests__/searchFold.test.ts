import { describe, it, expect } from 'vitest';
import vectors from '../search-fold.vectors.json';
import { asciiDigits, foldNumber, foldText, numberQueryOf, phoneDigits } from '../searchFold';

/** MUT-1408: the contract vectors (the Flutter folder runs the same file) and the properties the desk leans on. */

type Vector<T = string> = { in: string; out: T };

describe('search-fold.vectors.json', () => {
  it.each(vectors.text as Vector[])('foldText($in) = $out', ({ in: input, out }) => expect(foldText(input)).toBe(out));
  it.each(vectors.number as Vector[])('foldNumber($in) = $out', ({ in: input, out }) => expect(foldNumber(input)).toBe(out));
  it.each(vectors.phone as Vector[])('phoneDigits($in) = $out', ({ in: input, out }) => expect(phoneDigits(input)).toBe(out));
  it.each(vectors.numberQuery as Vector<string | null>[])('numberQueryOf($in) = $out', ({ in: input, out }) => expect(numberQueryOf(input)).toBe(out));
});

describe('the folds', () => {
  it('is idempotent', () => {
    for (const { in: input } of vectors.text as Vector[]) expect(foldText(foldText(input))).toBe(foldText(input));
  });

  it('lets a variant spelling find the name (احمد finds أحمد, a final nun finds a medial one)', () => {
    expect(foldText('أحمد').includes(foldText('احمد'))).toBe(true);
    expect(foldText('משה כהן').includes(foldText('מש'))).toBe(true);
  });

  it('turns Arabic-Indic and Persian digits into ASCII', () => {
    expect(asciiDigits('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹')).toBe('01234567890123456789');
  });
});
