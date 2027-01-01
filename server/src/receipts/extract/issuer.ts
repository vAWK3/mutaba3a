import { endsBlock, isCustomerLabel } from './buyer.js';
import { companyIn } from './company.js';
import { ADDRESSEE_HEADING, DETAIL_SECTION, hasKeyword, NOT_ISSUER_LINE, REGISTRATION, SELLER } from './keywords.js';
import { foldForMatch, hasEmbeddedLatin } from './normalize.js';
import type { Row, RowPart } from './types.js';

/**
 * MUT-591: the legal issuer of a document its vendor's software made. Names are read box by box, so two columns
 * printed on one line stay apart. A brand at the top or a payment processor is not the issuer. Pure.
 */

/** Rows under a heading that still belong to its column. */
const ADDRESSEE_ROWS = 5;
const SELLER_ROWS = 2;

export interface IssuerReading {
  value: string;
  conf: number;
}

interface Named extends IssuerReading {
  key: string;
  at: number;
  besideRegistration: boolean;
}

const keyOf = (name: string) => foldForMatch(name).replace(/[^\p{L}\p{N}]/gu, '');

export function isOwnName(name: string, ownNames: readonly string[]): boolean {
  const key = keyOf(name);
  return ownNames.map(keyOf).some((own) => own.length > 0 && (own.includes(key) || key.includes(own)));
}

export const isNotIssuer = (folded: string) => hasKeyword(folded, NOT_ISSUER_LINE);

/** The label heads its box: a word in the middle of a sentence («an authorised seller of …») is no label. */
const isSellerLabel = (folded: string) => SELLER.some((pattern) => folded.replace(/^[^\p{L}]+/u, '').search(pattern) === 0);

/** Whether two printed names are the same company's: one holds the other (a brand in its legal name). */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [keyOf(a), keyOf(b)];
  return x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x));
}

/** Whether the two boxes share a column; unplaced boxes (a text layer read line by line) are taken to. */
const sameColumn = (a: RowPart, b: RowPart) => !a.x || !b.x || (a.x[0] < b.x[1] && b.x[0] < a.x[1]);

const isAddresseeHeading = (part: RowPart) => isCustomerLabel(part) || hasKeyword(part.folded, ADDRESSEE_HEADING);

/** The boxes that are the addressee's: a bill-to heading's own, and those in its column until its block ends. */
function addresseeParts(rows: readonly Row[]): Set<RowPart> {
  const parts = new Set<RowPart>();
  rows.forEach((row, i) => {
    row.parts.forEach((heading, at) => {
      if (!isAddresseeHeading(heading)) return;
      parts.add(heading);
      // A bare heading («לכבוד:») is followed on its own line by the name.
      const beside = row.parts[at + 1];
      if (beside && /[:]\s*$/.test(heading.text)) parts.add(beside);
      for (const next of rows.slice(i + 1, i + 1 + ADDRESSEE_ROWS)) {
        if (endsBlock(next)) break;
        for (const part of next.parts) if (sameColumn(heading, part)) parts.add(part);
      }
    });
  });
  return parts;
}

function nameOf(part: RowPart, ownNames: readonly string[]): string | null {
  const name = companyIn(part.text);
  return name && !hasEmbeddedLatin(name) && !isOwnName(name, ownNames) ? name : null;
}

/** The company under an issuer's label: after it in its box, in the next box, or below it in its column. */
export function labelledIssuer(rows: readonly Row[], ownNames: readonly string[]): IssuerReading | null {
  const addressee = addresseeParts(rows);
  for (const [i, row] of rows.entries()) {
    for (const [at, label] of row.parts.entries()) {
      if (!isSellerLabel(label.folded)) continue;
      const below = rows.slice(i + 1, i + 1 + SELLER_ROWS).flatMap((next) => next.parts.filter((part) => sameColumn(label, part)));
      for (const part of [label, row.parts[at + 1], ...below]) {
        const name = part && !addressee.has(part) && !isNotIssuer(part.folded) ? nameOf(part, ownNames) : null;
        if (name) return { value: name, conf: part!.conf };
      }
    }
  }
  return null;
}

/**
 * The only company the document names outside its bill-to column and its bank or software lines; of several, the only
 * one on a line with a registration number; else none. Names listed in a bill's detail section count only when none is
 * named before it.
 */
export function soleCompany(rows: readonly Row[], ownNames: readonly string[]): IssuerReading | null {
  const addressee = addresseeParts(rows);
  const named: Named[] = rows.flatMap((row, at) =>
    row.parts.flatMap((part): Named[] => {
      const above = rows[at - 1]?.parts.filter((p) => sameColumn(p, part)) ?? [];
      if (addressee.has(part) || isNotIssuer(row.folded) || above.some((p) => isNotIssuer(p.folded))) return [];
      const value = nameOf(part, ownNames);
      return value ? [{ value, conf: part.conf, key: keyOf(value), at, besideRegistration: hasKeyword(row.folded, REGISTRATION) }] : [];
    }),
  );
  const detail = rows.findIndex((row) => hasKeyword(row.folded, DETAIL_SECTION));
  const before = named.filter((n) => detail < 0 || n.at < detail);
  const pool = before.length ? before : named;
  const only = (list: Named[]) => (new Set(list.map((n) => n.key)).size === 1 ? list[0]! : null);
  const pick = only(pool) ?? only(pool.filter((n) => n.besideRegistration));
  return pick ? { value: pick.value, conf: pick.conf } : null;
}
