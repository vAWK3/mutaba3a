import { HOME_COUNTRY } from '../../../issuing/export.js';
import { legalAmountsOf } from '../../../issuing/legal-amounts.js';
import type { DealerType } from '../../../issuing/types.js';
import type { ExpenseRecord, IssuedDocumentRecord } from '../../../repositories/ports.js';
import type { VatPeriod } from '../../../vat-periods/types.js';
import { normalizeTaxId } from '../tax-id.js';
import { closingRecord, headerRecord, toShekels, transactionRecord, type Pcn874Line, type Pcn874Totals } from './layout.js';

/**
 * MUT-1323: the detailed VAT report (PCN874) of one profile for one VAT period, from its issued documents (sales) and
 * its approved expenses (inputs). Pure: no store, no clock. Rules per line are in docs/operations/tax-authority/pcn874/spec.md.
 */

export type IssuedForPcn874 = Pick<IssuedDocumentRecord, 'docType' | 'number' | 'documentDate' | 'customer' | 'allocationNumber'> &
  // What `legalAmountsOf` reads: the document's own figures and, on a foreign-currency one, its frozen shekel figures.
  Pick<IssuedDocumentRecord, 'currency' | 'subtotalMinor' | 'discountMinor' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'baseCurrency' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'>;
export type ExpenseForPcn874 = Pick<ExpenseRecord, 'id' | 'occurredOn' | 'currency' | 'amountMinor' | 'netMinor' | 'vatMinor' | 'vendorId' | 'allocationNumber' | 'deletedAt'> & { approval?: ExpenseRecord['approval'] | undefined };

export interface Pcn874Input {
  /** The profile's VAT number, nine digits. */
  dealer: string;
  period: VatPeriod;
  /** YYYY-MM-DD, the day the file is made. */
  generatedOn: string;
  issued: readonly IssuedForPcn874[];
  expenses: readonly ExpenseForPcn874[];
  /** The registration number of each vendor the expenses name (vendorId → registrationNo). */
  vendorRegistrations: ReadonlyMap<string, string | null>;
  /** MUT-2890: each such vendor's country, where a person said it (vendorId → alpha-2). */
  vendorCountries?: ReadonlyMap<string, string | null>;
}

export interface Pcn874File {
  /** CRLF lines, ASCII. */
  bytes: Uint8Array;
  /** `PCN874-<dealer>-<YYYYMM>.txt` */
  filename: string;
  /** Expenses with VAT left out for want of a supplier number (or in another currency). */
  excluded: number;
  sales: number;
  inputs: number;
  /** The expenses written as `T` lines, and those left out whose supplier is abroad (MUT-2890). */
  inputExpenseIds: string[];
  /** `numbered`: with a number and in shekels, so only the country keeps it out. */
  abroadExpenses: Array<{ id: string; numbered: boolean }>;
}

/** Sales document types and their sign (spec.md "How MTB3A fills it"); receipts and payment requests never appear. */
const SALE_SIGN: Partial<Record<IssuedDocumentRecord['docType'], 1n | -1n>> = { TAX_INVOICE: 1n, TAX_INVOICE_RECEIPT: 1n, CREDIT_NOTE: -1n };

const inPeriod = (day: string, period: VatPeriod) => day >= period.startDate && day <= period.endDate;

/** H3: YYYYMM of the period's first month (spec.md open points). */
export function reportMonth(period: VatPeriod): string {
  return `${period.year}${String(period.firstMonth).padStart(2, '0')}`;
}

/** MUT-2874: as the uniform file (MUT-1853): a client abroad's number is never an Israeli VAT number, whatever its digits. */
function customerTaxId(customer: IssuedDocumentRecord['customer']): string | null {
  if (customer['country'] && customer['country'] !== HOME_COUNTRY) return null;
  const raw = customer['taxId'];
  return typeof raw === 'string' ? normalizeTaxId(raw) : null;
}

/**
 * MUT-2870: the shekels the document legally carries (`legalAmountsOf`: a foreign-currency one's, frozen at issue), so the
 * same period gives the same figures on every download. A document with none (foreign currency, no base figures: nothing
 * MTB3A issues today) stops the whole file rather than going in at its foreign figures.
 */
function shekelsOf(document: IssuedForPcn874): { netMinor: bigint; vatMinor: bigint } {
  const legal = legalAmountsOf(document);
  if (legal.currency !== 'ILS') {
    throw new RangeError(`pcn874: ${document.docType.toLowerCase().replaceAll('_', ' ')} ${document.number} of ${document.documentDate} is in ${legal.currency} with no shekel figures on record; no file is made for this period`);
  }
  return legal;
}

/** Stored minor units only, never recomputed from gross (plan risk "rounding"). */
function saleLines(input: Pcn874Input): Pcn874Line[] {
  return input.issued
    .filter((d) => SALE_SIGN[d.docType] !== undefined && inPeriod(d.documentDate, input.period))
    .sort((a, b) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : a.number - b.number))
    .map((d) => {
      const sign = SALE_SIGN[d.docType]!;
      const taxId = customerTaxId(d.customer);
      const { netMinor, vatMinor } = shekelsOf(d);
      return {
        type: taxId ? 'S' : 'L',
        counterparty: taxId,
        date: d.documentDate,
        reference: d.number,
        vat: sign * toShekels(vatMinor < 0n ? -vatMinor : vatMinor),
        net: sign * toShekels(netMinor < 0n ? -netMinor : netMinor),
        allocation: d.allocationNumber,
      };
    });
}

function inputLines(input: Pcn874Input): { lines: Pcn874Line[]; excluded: number; inputExpenseIds: string[]; abroadExpenses: Array<{ id: string; numbered: boolean }> } {
  const lines: Pcn874Line[] = [];
  const inputExpenseIds: string[] = [];
  const abroadExpenses: Array<{ id: string; numbered: boolean }> = [];
  let excluded = 0;
  const candidates = input.expenses
    .filter((e) => e.deletedAt === null && (e.approval ?? 'APPROVED') === 'APPROVED' && inPeriod(e.occurredOn, input.period) && (e.vatMinor ?? 0n) !== 0n)
    .sort((a, b) => (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : a.id < b.id ? -1 : 1));
  for (const e of candidates) {
    const registration = e.vendorId ? input.vendorRegistrations.get(e.vendorId) : null;
    const supplier = registration ? normalizeTaxId(registration) : null;
    const country = e.vendorId ? input.vendorCountries?.get(e.vendorId) : null;
    // MUT-2890: a supplier abroad is never an Israeli input line (`T`), whatever digits its number has; not said = as before.
    const abroad = Boolean(country) && country !== HOME_COUNTRY;
    if (!supplier || e.currency !== 'ILS' || abroad) {
      if (abroad) abroadExpenses.push({ id: e.id, numbered: Boolean(supplier) && e.currency === 'ILS' });
      excluded += 1;
      continue;
    }
    const vat = e.vatMinor!;
    const net = e.netMinor ?? e.amountMinor - vat;
    lines.push({ type: 'T', counterparty: supplier, date: e.occurredOn, reference: null, vat: toShekels(vat), net: toShekels(net), allocation: e.allocationNumber });
    inputExpenseIds.push(e.id);
  }
  return { lines, excluded, inputExpenseIds, abroadExpenses };
}

/** Header totals from the rounded lines, so the header always equals the lines (AC3). */
export function totalsOf(sales: readonly Pcn874Line[], inputs: readonly Pcn874Line[]): Pcn874Totals {
  const sum = (lines: readonly Pcn874Line[], pick: (l: Pcn874Line) => bigint) => lines.reduce((s, l) => s + pick(l), 0n);
  const taxable = sales.filter((l) => l.vat !== 0n);
  const exempt = sales.filter((l) => l.vat === 0n);
  return {
    taxableSales: sum(taxable, (l) => l.net),
    salesVat: sum(taxable, (l) => l.vat),
    salesCount: sales.length,
    exemptSales: sum(exempt, (l) => l.net),
    otherInputsVat: sum(inputs, (l) => l.vat),
    equipmentInputsVat: 0n,
    inputsCount: inputs.length,
  };
}

export function buildPcn874(input: Pcn874Input): Pcn874File {
  const dealer = normalizeTaxId(input.dealer);
  if (!dealer) throw new RangeError('pcn874: the profile has no valid VAT number');
  const sales = saleLines(input);
  const { lines: inputs, excluded, inputExpenseIds, abroadExpenses } = inputLines(input);
  const month = reportMonth(input.period);
  const records = [headerRecord(dealer, month, input.generatedOn, totalsOf(sales, inputs)), ...sales.map(transactionRecord), ...inputs.map(transactionRecord), closingRecord(dealer)];
  const text = records.map((r) => `${r}\r\n`).join('');
  if (!/^[\x20-\x7e\r\n]*$/.test(text)) throw new RangeError('pcn874: non-ASCII output');
  return { bytes: new TextEncoder().encode(text), filename: `PCN874-${dealer}-${month}.txt`, excluded, sales: sales.length, inputs: inputs.length, inputExpenseIds, abroadExpenses };
}

/** Why the file isn't offered for a period (AC2). */
export type VatDetailedRefusal = 'NOT_LICENSED_DEALER' | 'ISSUES_ELSEWHERE' | 'PERIOD_OPEN';

export interface AvailabilityProfile {
  country: string | null;
  dealerType: DealerType | null;
  /** True when MTB3A issued the profile's documents on every day of the period (not "issues elsewhere"). */
  issuesHereThroughout: boolean;
}

/** AC2: an Israeli licensed dealer or company that issues in MTB3A, for a period that has ended. */
export function vatDetailedAvailability(profile: AvailabilityProfile, period: VatPeriod, today: string): { ok: true } | { ok: false; reason: VatDetailedRefusal } {
  if (profile.country !== 'IL' || (profile.dealerType !== 'LICENSED' && profile.dealerType !== 'COMPANY')) return { ok: false, reason: 'NOT_LICENSED_DEALER' };
  if (!profile.issuesHereThroughout) return { ok: false, reason: 'ISSUES_ELSEWHERE' };
  if (today <= period.endDate) return { ok: false, reason: 'PERIOD_OPEN' };
  return { ok: true };
}
