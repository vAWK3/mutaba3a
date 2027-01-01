import type { Locale } from '../brand/index.js';

export type Dir = 'ltr' | 'rtl';
export const dirOf = (l: Locale): Dir => (l === 'en' ? 'ltr' : 'rtl');

/** Marks that would open or close someone else's isolate, and control characters other than a line break. */
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
export const cleaned = (s: string): string => s.replace(/\r\n?/g, '\n').replace(HIDDEN, '');

/** In plain text: a value keeps its own direction and doesn't move what is around it. */
export const isolated = (s: string, ltr: boolean): string => `${ltr ? '\u2066' : '\u2068'}${s}\u2069`;

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** The direction of a text by its first letter; without letters it is a number or a sign, and reads left to right. */
export const sideOf = (s: string): Dir => RTL.test(/\p{L}/u.exec(s)?.[0] ?? '') ? 'rtl' : 'ltr';
const LATIN = /(\p{Script=Latin}[\p{Script=Latin}\p{M}\p{N}]*(?:[ .,:/@&'’_+-]+[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{M}\p{N}]*)*)/u;
/** Arabic or Hebrew with Latin words in it, cut where the direction turns. A text of one direction is one piece. */
export const inRuns = (s: string): Array<{ text: string; ltr: boolean }> =>
  !RTL.test(s) ? [{ text: s, ltr: false }] : s.split(LATIN).map((text, n) => ({ text, ltr: n % 2 === 1 })).filter((r) => r.text);
