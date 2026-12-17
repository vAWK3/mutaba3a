import type { IsoDate } from '../dates.js';
import { convertMinor } from '../issuing/fx.js';
import { currentPeriod } from '../reminders/periods.js';
import { computeVat, type VatTreatment } from '../vat.js';
import type { FilingPeriodKind, VatPeriod, VatPeriodKind } from '../vat-periods/types.js';

/**
 * MUT-1795 (epic MUT-1402, ADR-635): the VAT a VAT-registered business might lose because expenses in the VAT period
 * still need a receipt. Pure: the loader (vat-at-risk-load.ts) reads the rows, the period rules and the rates first.
 *
 * What counts (plan T1–T4): the expenses on Needs receipt (ADR-620's one query; "Without receipt" is the person's own
 * decision and never counts) dated in the period whose return is next due. Per expense:
 * - VAT recorded (STANDARD_RATED, VAT above 0) → that VAT (`recordedMinor`); a foreign currency is converted at the
 *   official rate of the expense's day (ADR-004), and with no rate for that day it is `unknown`, never 0;
 * - ZERO_RATED, EXEMPT, OUT_OF_SCOPE, or a recorded VAT of 0 → not counted (no VAT to lose);
 * - no VAT recorded and shekels → estimated at the standard rate of the expense's day, VAT inside the gross
 *   (`estimatedMinor`); no rate for that day → the state is RATE_MISSING and no amount is given, never 0;
 * - no VAT recorded and a foreign currency → `unknown` (a foreign supplier charges no Israeli VAT: never guessed);
 * - a Salaries expense with no VAT recorded → not counted (salaries carry no VAT).
 */

export const VAT_AT_RISK_STATES = ['OK', 'NOT_REGISTERED', 'NO_PERIOD', 'RATE_MISSING'] as const;
export type VatAtRiskState = (typeof VAT_AT_RISK_STATES)[number];

/** What the calculator reads of one expense on Needs receipt. */
export interface VatAtRiskExpense {
  id: string;
  occurredOn: IsoDate;
  /** The gross paid, minor units of `currency`. */
  amountMinor: bigint;
  currency: string;
  vatTreatment: VatTreatment | null;
  vatMinor: bigint | null;
  /** In the Salaries category (a seeded name in any language). */
  salary: boolean;
}

/** One official rate the answer used: `rate` base-currency units per 1 `currency`, as published for `date`. */
export interface VatAtRiskFx {
  currency: string;
  /** The expense's day the rate was asked for. */
  date: IsoDate;
  rate: string;
  source: string;
  publishedOn: string;
}

export interface VatAtRiskInput {
  /** False for a personal profile and a dealer with no VAT to reclaim (exempt, non-profit). */
  registered: boolean;
  /** The period counted (`periodDue`); null = the profile files no VAT. */
  period: VatPeriod | null;
  /** The base currency amounts are given in (Israel: ILS). */
  baseCurrency: string;
  expenses: readonly VatAtRiskExpense[];
  /** The standard rate in basis points on a day; null = none known for it. */
  standardRateOn: (date: IsoDate) => number | null;
  /** Official rates keyed `date|currency` (`fxKey`); a missing key = no rate for that day. */
  rates: ReadonlyMap<string, Omit<VatAtRiskFx, 'currency' | 'date'>>;
}

export interface VatAtRisk {
  state: VatAtRiskState;
  period: { key: string; start: IsoDate; end: IsoDate } | null;
  /** The counted expenses, `unknown` ones included. */
  count: number;
  /** Their ids, sorted (Books check R17 names them). */
  expenseIds: string[];
  /** recorded + estimated, minor units of the base currency; null unless OK. */
  vatMinor: bigint | null;
  recordedMinor: bigint | null;
  estimatedMinor: bigint | null;
  /** Counted, but with no amount that can be stated: foreign with no VAT recorded, or no official rate for the day. */
  unknownCount: number;
  fx: VatAtRiskFx[];
}

export const fxKey = (date: string, currency: string): string => `${date}|${currency}`;

/** Treatments that carry no VAT to lose. */
const NO_VAT: ReadonlySet<VatTreatment> = new Set(['ZERO_RATED', 'EXEMPT', 'OUT_OF_SCOPE']);

const noVatRecorded = (e: VatAtRiskExpense): boolean => e.vatTreatment === null || (e.vatTreatment === 'STANDARD_RATED' && e.vatMinor === null);

type Kind = 'recorded' | 'estimate' | 'skip';

function kindOf(e: VatAtRiskExpense): Kind {
  if (e.vatTreatment !== null && NO_VAT.has(e.vatTreatment)) return 'skip';
  if (noVatRecorded(e)) return e.salary ? 'skip' : 'estimate';
  return e.vatMinor !== null && e.vatMinor > 0n ? 'recorded' : 'skip';
}

const empty = (state: VatAtRiskState, period: VatAtRisk['period']): VatAtRisk => ({ state, period, count: 0, expenseIds: [], vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: 0, fx: [] });

export function vatAtRisk(input: VatAtRiskInput): VatAtRisk {
  if (!input.registered) return empty('NOT_REGISTERED', null);
  if (!input.period) return empty('NO_PERIOD', null);
  const { startDate, endDate } = input.period;
  const period = { key: input.period.key, start: startDate, end: endDate };
  const base = input.baseCurrency;

  let recorded = 0n;
  let estimated = 0n;
  let unknown = 0;
  let rateMissing = false;
  const ids: string[] = [];
  const used = new Map<string, VatAtRiskFx>();

  for (const e of input.expenses) {
    if (e.occurredOn < startDate || e.occurredOn > endDate) continue;
    const kind = kindOf(e);
    if (kind === 'skip') continue;
    ids.push(e.id);
    if (kind === 'recorded') {
      if (e.currency === base) {
        recorded += e.vatMinor!;
        continue;
      }
      const rate = input.rates.get(fxKey(e.occurredOn, e.currency));
      if (!rate) {
        unknown += 1;
        continue;
      }
      used.set(fxKey(e.occurredOn, e.currency), { currency: e.currency, date: e.occurredOn, ...rate });
      recorded += convertMinor(e.vatMinor!, rate.rate, e.currency, base);
      continue;
    }
    if (e.currency !== base) {
      unknown += 1;
      continue;
    }
    const rate = input.standardRateOn(e.occurredOn);
    if (rate === null || rate <= 0) {
      rateMissing = true;
      continue;
    }
    estimated += computeVat({ amountMinor: e.amountMinor, pricingBasis: 'VAT_INCLUSIVE', treatment: 'STANDARD_RATED', rateBasisPoints: rate }).vatMinor;
  }

  ids.sort();
  const fx = [...used.values()].sort((a, b) => a.currency.localeCompare(b.currency) || a.date.localeCompare(b.date));
  if (rateMissing) return { state: 'RATE_MISSING', period, count: ids.length, expenseIds: ids, vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: unknown, fx };
  return { state: 'OK', period, count: ids.length, expenseIds: ids, vatMinor: recorded + estimated, recordedMinor: recorded, estimatedMinor: estimated, unknownCount: unknown, fx };
}

/** The pack's period rules the choice reads (`pack.vat.periods`). */
export interface PeriodRules {
  latestEnded: (kind: FilingPeriodKind, today: IsoDate) => VatPeriod | null;
  dueDate: (period: VatPeriod) => IsoDate | null;
}

/**
 * The period whose return is next due (MUT-1795 amendment, 2026-12-17): from a period's end until its filing due day
 * (inclusive; Israel: the 15th of the next month for monthly and bimonthly), the period that just ended; after that, the
 * one that holds today. Null when the profile files no VAT.
 */
export function periodDue(kind: VatPeriodKind, today: IsoDate, rules: PeriodRules): VatPeriod | null {
  if (kind === 'NONE') return null;
  const ended = rules.latestEnded(kind, today);
  const due = ended ? rules.dueDate(ended) : null;
  if (ended && due && ended.endDate < today && today <= due) return ended;
  return currentPeriod(kind, today, rules.latestEnded);
}
