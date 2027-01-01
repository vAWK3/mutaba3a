import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * `catalog/jurisdictions.json` (BAR-219): who collects, who sells, who issues the invoice, in which currency and with which
 * tax, by the country of whoever is invoiced (the bill-to). A country with no row gets `default`. Vendored with the catalog.
 */
export const DEFAULT = 'default';
/** What an engine can collect through. A new one is its adapter in the engine, then its name here, then a row. */
export const PROVIDERS = ['stripe'] as const;

const day = z.iso.date();
const rowSchema = z.strictObject({
  country: z.union([z.literal(DEFAULT), z.string().regex(/^[A-Z]{2}$/)]),
  from: day,
  /** The last day it holds. A started row is never edited: it is closed, and a new one follows. */
  to: day.optional(),
  provider: z.string().min(1),
  /** The company that sells, by its legal name. */
  seller: z.string().trim().min(1),
  issuedBy: z.enum(['provider', 'mtb3a']),
  /** What an account made for the country is in, unless a line is sold in euros there (`currencyFor`). */
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** On top of a price, never inside it. `us`: at `percent`, where the engine has that country's tax switched on. */
  tax: z.discriminatedUnion('addedBy', [z.strictObject({ addedBy: z.literal('provider') }), z.strictObject({ addedBy: z.literal('us'), name: z.string().min(1), percent: z.number().positive().max(100) })]),
});
export type JurisdictionRow = z.infer<typeof rowSchema>;

const LAST = '9999-12-31';
const meets = (a: JurisdictionRow, b: JurisdictionRow) => a.country === b.country && a.from <= (b.to ?? LAST) && b.from <= (a.to ?? LAST);

/** `providers`: what the engine reading it can collect through. */
export const jurisdictionTable = (providers: readonly string[] = PROVIDERS) => z.strictObject({ version: z.string().min(1), rows: z.array(rowSchema) }).superRefine((t, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  for (const r of t.rows) if (!providers.includes(r.provider)) issue(`${r.country}: no provider ${r.provider}`);
  for (const r of t.rows) if (r.to !== undefined && r.to < r.from) issue(`${r.country}: a row ends before it starts`);
  if (t.rows.some((a, i) => t.rows.some((b, j) => i < j && meets(a, b)))) issue('two rows of one country meet');
  if (!t.rows.some((r) => r.country === DEFAULT && r.to === undefined)) issue('no default row without an end');
});
export type JurisdictionTable = z.infer<ReturnType<typeof jurisdictionTable>>;

/** Read once at start; a table that breaks its schema stops the process. */
export function loadJurisdictions(source: URL = new URL('../catalog/jurisdictions.json', import.meta.url)): JurisdictionTable {
  return jurisdictionTable().parse(JSON.parse(readFileSync(source, 'utf8')));
}

/** The row of a bill-to country on a day; `default` for one with none, and for a country nobody knows. */
export function rowFor(t: JurisdictionTable, country: string | undefined, on: string): JurisdictionRow {
  const at = (c: string | undefined) => t.rows.find((r) => r.country === c && r.from <= on && on <= (r.to ?? LAST));
  const row = at(country) ?? at(DEFAULT);
  if (!row) throw new Error(`no jurisdiction row on ${on}`);
  return row;
}
