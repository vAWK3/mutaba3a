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
