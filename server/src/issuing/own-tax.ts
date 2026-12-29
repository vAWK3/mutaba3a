import { validationError } from '../agreements/compose.js';
import { issuedUnderCore, type JurisdictionPack } from '../jurisdictions/index.js';
import type { AppPlatform } from '../auth/minimum-build.js';
import type { IssuedDocumentRecord, IssuerDetailsInput, IssuerDetailsRecord } from '../repositories/ports.js';

/**
 * MUT-2419 (ADR-785): the tax of a business with no country layer: a name and a rate it sets itself, or none. Each line may
 * change the rate, 0 included. Nothing here checks a rate against any country.
 */
export interface OwnTax {
  name: string;
  rateBasisPoints: number;
}

/** What a credit note calls the tax of an invoice issued before the business had named one. */
const UNNAMED_TAX = 'VAT';

type Rules = Pick<JurisdictionPack, 'vat'>;
type TaxedIssuer = Pick<IssuerDetailsRecord, 'taxName' | 'taxRateBasisPoints'>;

/** The tax a new document carries; a credit note keeps its original's. Null: none, or the country sets it. */
export function ownTaxOf(rules: Rules, issuer: TaxedIssuer, original: IssuedDocumentRecord | null): OwnTax | null {
  if (rules.vat.statutory) return null;
  if (original) {
    const name = original.issuer['taxName'];
    if (typeof name === 'string' && name) return { name, rateBasisPoints: original.vatRateBasisPoints };
    return original.vatRateBasisPoints > 0 ? { name: UNNAMED_TAX, rateBasisPoints: original.vatRateBasisPoints } : null;
  }
  return issuer.taxName ? { name: issuer.taxName, rateBasisPoints: issuer.taxRateBasisPoints ?? 0 } : null;
}

/**
 * The rates typed on lines: refused while the business charges no tax. A credit note's are its invoice's own: with several
 * there, each line says which. (Under a country's rate `composeDocument` refuses any.)
 */
export function assertOwnRates(rules: Rules, body: { docType: string; lines: ReadonlyArray<{ taxRateBasisPoints?: number | undefined; vatExempt?: boolean | undefined }> }, issuer: TaxedIssuer, original: IssuedDocumentRecord | null): void {
  if (rules.vat.statutory || body.docType === 'RECEIPT') return;
  const field = { field: 'taxRateBasisPoints' };
  if (!ownTaxOf(rules, issuer, original) && body.lines.some((l) => (l.taxRateBasisPoints ?? 0) > 0)) throw validationError('TAX_NOT_SET', 'Set the tax’s name and rate first', field);
  if (!original) return;
  const rates = new Set(original.lines.map((l) => l.vatRateBasisPoints));
  for (const line of body.lines) {
    const rate = line.vatExempt ? 0 : line.taxRateBasisPoints;
    if (rate === undefined && rates.size > 1) throw validationError('TAX_RATE_REQUIRED', 'The invoice has several tax rates: say each line’s', field);
    if (rate !== undefined && !rates.has(rate)) throw validationError('TAX_RATE_NOT_ON_ORIGINAL', 'A credit note keeps its invoice’s tax rates', field);
  }
}

/** The issuer columns a save sets: absent keeps them, null charges none. A country with its own rate takes none. */
export function taxColumnsOf(rules: Rules, tax: OwnTax | null | undefined): Pick<IssuerDetailsInput, 'taxName' | 'taxRateBasisPoints'> {
  if (tax === undefined) return {};
  if (tax && rules.vat.statutory) throw validationError('FIELD_NOT_FOR_COUNTRY', 'The tax is set by the country’s rules', { field: 'tax' });
  return { taxName: tax?.name ?? null, taxRateBasisPoints: tax?.rateBasisPoints ?? null };
}

/** A document's own rate per line, to copy it (a repeat, a new round); nothing under a country's rate. */
export const copiedRate = (doc: Pick<IssuedDocumentRecord, 'jurisdictionPackVersion'>, line: { vatRateBasisPoints: number }): { taxRateBasisPoints?: number } =>
  issuedUnderCore(doc.jurisdictionPackVersion) ? { taxRateBasisPoints: line.vatRateBasisPoints } : {};

/**
 * The first phone build that shows these documents, per platform (null: none yet, MUT-907). An older one would show Israel's
 * words around them, so it is told to update. The portal sends no platform and is never asked.
 */
export const CORE_ISSUING_BUILDS: Readonly<Record<AppPlatform, number | null>> = { ios: null, android: null };

export function phoneTooOld(platform: string | undefined, build: string | undefined): boolean {
  if (platform !== 'ios' && platform !== 'android') return false;
  const floor = CORE_ISSUING_BUILDS[platform];
  return floor === null || !(Number.parseInt(build ?? '', 10) >= floor);
}
