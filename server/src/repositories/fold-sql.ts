import { Prisma } from '@prisma/client';
import { FOLD_DROPPED, FOLD_LETTERS, FOLD_SPACES } from '../text/search-fold.js';

const FOLD_FROM = Object.keys(FOLD_LETTERS).join('') + FOLD_SPACES + FOLD_DROPPED;
const FOLD_TO = Object.values(FOLD_LETTERS).join('') + ' '.repeat(FOLD_SPACES.length);

/**
 * MUT-1837: `foldText` (text/search-fold.ts) in SQL, from its own tables, in its order: digits, NFKC, letters and
 * dropped marks, lower case, runs of space. Folded on read: issued_documents refuses UPDATE, so no folded column can be
 * filled for the documents there are. The store contract runs the shared vectors through both.
 */
export function foldSql(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`btrim(regexp_replace(lower(translate(normalize(translate(${column}, ${'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'}, ${'01234567890123456789'}), NFKC), ${FOLD_FROM}, ${FOLD_TO})), ' +', ' ', 'g'))`;
}

/*
 * MUT-2546: folding every row costs about 20 µs a row, too slow to type against on a large book. So the term is
 * unfolded instead: a pattern of every way it can be written, matched against the text as stored (about 0.4 µs). It says
 * exactly what the fold says for a text made only of PLAIN characters, those Unicode's NFKC leaves alone wherever they
 * stand; a text with any other one (full-width letters, presentation forms, combining marks) is folded as before.
 */
const hex = (ch: string): string => {
  const code = ch.codePointAt(0)!;
  return code > 0xffff ? `\\U${code.toString(16).padStart(8, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
};
/** The characters as ranges: Postgres matches a class of a hundred listed characters three times slower than its ranges. */
function classOf(chars: string): string {
  const codes = [...chars].map((ch) => ch.codePointAt(0)!).sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const code of codes) {
    const last = runs.at(-1);
    if (last && code <= last[1] + 1) last[1] = code;
    else runs.push([code, code]);
  }
  return runs.map(([from, to]) => (from === to ? hex(String.fromCodePoint(from)) : `${hex(String.fromCodePoint(from))}-${hex(String.fromCodePoint(to))}`)).join('');
}
const DROPPED = classOf(FOLD_DROPPED);
const SPACES = classOf(' \t\n\v\f\r');
const UNCOMMON = '[^\\u0001-\\u007f\\u00c0-\\u00ff\\u0591-\\u05f4\\u0600-\\u0652\\u0656-\\u0674\\u0679-\\u06ff\\u2013\\u2014\\u2018\\u2019\\u201c\\u201d\\u20aa\\u20ac]';

/** Every PLAIN character that folds to `ch`, as a bracket expression. */
function writtenAs(ch: string): string {
  const letters = Object.entries(FOLD_LETTERS).flatMap(([from, to]) => (to === ch ? [from] : []));
  const digit = /^[0-9]$/.test(ch) ? [0x0660, 0x06f0].map((zero) => String.fromCharCode(zero + Number(ch))) : [];
  const upper = ch.toUpperCase();
  return `[${[ch, ...letters, ...digit, ...([...upper].length === 1 && upper !== ch && upper.toLowerCase() === ch ? [upper] : [])].map(hex).join('')}]`;
}

const patternOf = (folded: string): string => [...folded].map((ch) => (ch === ' ' ? `[${SPACES}][${SPACES}${DROPPED}]*` : writtenAs(ch))).join(`[${DROPPED}]*`);
const EDGE = `[${SPACES}${DROPPED}]*`;

// Most rows are neither the term nor uncommon, and one pattern says so.
const matches = (column: Prisma.Sql, pattern: string, folded: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`(${column} ~ ${`${UNCOMMON}|${pattern}`} AND CASE WHEN ${column} ~ ${UNCOMMON} THEN ${folded} ELSE ${column} ~ ${pattern} END)`;

/** `foldText(column).includes(folded)`; `folded` is `foldText`'s answer and not empty. */
export const foldedContains = (column: Prisma.Sql, folded: string): Prisma.Sql => matches(column, patternOf(folded), Prisma.sql`position(${folded} in ${foldSql(column)}) > 0`);
/** `foldText(column) === folded`. */
export const foldedIs = (column: Prisma.Sql, folded: string): Prisma.Sql => matches(column, `^${EDGE}${patternOf(folded)}${EDGE}$`, Prisma.sql`${foldSql(column)} = ${folded}`);
/** `foldText(column).startsWith(folded)`. */
export const foldedStarts = (column: Prisma.Sql, folded: string): Prisma.Sql => matches(column, `^${EDGE}${patternOf(folded)}`, Prisma.sql`starts_with(${foldSql(column)}, ${folded})`);

/** The digits as typed anywhere in the text, whatever stands between them: a cheap test before an exact one. */
export const digitsWithin = (column: Prisma.Sql, digits: string): Prisma.Sql => Prisma.sql`${column} ~ ${[...digits].map(writtenAs).join('[^0-9\\u0660-\\u0669\\u06f0-\\u06f9]*')}`;
