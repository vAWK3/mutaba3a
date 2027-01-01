import { z } from 'zod';

/** The shape of `catalog/catalog.json` (BAR-143, docs/bar-123/plan.md §4.3). Beside the code, because the service reads it too. */
export const APPS = ['mtb3a', 'malafat', 'mthool', 'makhzan'] as const;
export const UNITS = ['employees', 'users'] as const;
export const INTERVALS = ['month', 'year'] as const;

const day = z.iso.date();
const lineId = z.string().regex(/^(mtb3a|malafat|mthool|makhzan)\.[a-z][a-z0-9_]*$/);

/** One price from one day. A new price is a new row (with `to` on the old one); an amount is never edited. Before VAT. */
export const priceSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  amountMinor: z.int().min(0),
  /** Charged instead in an organization's first year with a plan of the app. */
  firstYearMinor: z.int().min(0).optional(),
  /** A per-unit price: the least a month with any unit costs an organization. A month with none costs nothing. */
  minimumMinor: z.int().positive().optional(),
  interval: z.enum(INTERVALS),
  /** The same price in other money, to read before paying (BAR-317). Nobody is charged in it. */
  shown: z.array(z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), amountMinor: z.int().min(0), minimumMinor: z.int().positive().optional() })).min(1).optional(),
  from: day,
  /** The last day it is offered. Whoever subscribed inside the row keeps it. */
  to: day.optional(),
});

export const lineSchema = z.strictObject({
  line: lineId,
  /** The app's plan this line is. An organization has at most one plan line per app; add-ons and units have none. */
  plan: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
  kind: z.enum(['flat', 'per_unit']),
  unit: z.enum(UNITS).optional(),
  countRule: z.literal('present_any_day').optional(),
  /** Units the plan already includes: only the count above it is charged. */
  includedUnits: z.int().min(0).optional(),
  /** Entitlement keys it turns on, in ADR-519's names. */
  grants: z.array(z.strictObject({ key: z.string(), limits: z.record(z.string(), z.int().min(0)).optional(), /** BAR-347: its limits add to what other lines and plans give the same key, instead of the highest winning. */ add: z.literal(true).optional() })),
  /** Lines that come with it at no charge. */
  includes: z.array(lineId).optional(),
  /** BAR-347: not offered for a person to add or price (`LINE_UNKNOWN`). Kept for whoever has it and for the operator's move; its prices stay as they are. */
  offSale: z.literal(true).optional(),
  /** BAR-349: per-unit lines that start, change and end with this plan, in one step. They can't be bought or ended alone. */
  comesWith: z.array(lineId).min(1).optional(),
  /** The organization must have one of these. */
  requires: z.array(lineId).min(1).optional(),
  trialDays: z.int().positive().optional(),
  /** MUT-2634: added to a plan it `requires`. Its limits add to the plan's, it is charged in full when bought, and it is taken off from the next month. */
  pack: z.literal(true).optional(),
  /** A pack bought any number of times. */
  many: z.literal(true).optional(),
  prices: z.array(priceSchema).min(1),
});

type Line = z.infer<typeof lineSchema>;

/** What an operator's one-time setup fee for an app is charged as (BAR-238). It has no price here: the amount is given each time. */
export const setupFeeLine = (app: App): string => `${app}.setup_fee`;

const overlaps = (l: Line): boolean =>
  l.prices.some((a, i) => l.prices.some((b, j) => i < j && a.currency === b.currency && a.interval === b.interval && a.from <= (b.to ?? '9999') && b.from <= (a.to ?? '9999')));

export const catalogSchema = z
  .strictObject({ version: z.string().min(1), apps: z.array(z.strictObject({ app: z.enum(APPS), lines: z.array(lineSchema) })) })
  .superRefine((c, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    const lines = c.apps.flatMap((a) => a.lines);
    const ids = new Set(lines.map((l) => l.line));
    if (ids.size !== lines.length) issue('a line is listed twice');
    if (new Set(c.apps.map((a) => a.app)).size !== c.apps.length) issue('an app is listed twice');
    for (const a of c.apps)
      for (const l of a.lines) {
        if (!l.line.startsWith(`${a.app}.`)) issue(`${l.line} is listed under ${a.app}`);
        if ((l.kind === 'per_unit') !== (l.unit !== undefined && l.countRule !== undefined)) issue(`${l.line}: a per-unit line, and only one, has a unit and a countRule`);
        if (l.kind === 'flat' && l.includedUnits !== undefined) issue(`${l.line}: only a per-unit line includes units`);
        // Units are counted by closed month, so there is no yearly per-unit price.
        if (l.kind === 'per_unit' && l.prices.some((p) => p.interval === 'year')) issue(`${l.line}: a per-unit price is monthly`);
        for (const p of l.prices) if (p.to !== undefined && p.to < p.from) issue(`${l.line}: a price ends before it starts`);
        if (!l.plan && l.prices.some((p) => p.firstYearMinor !== undefined)) issue(`${l.line}: only a plan has a first-year price`);
        for (const p of l.prices) if (p.firstYearMinor !== undefined && p.firstYearMinor >= p.amountMinor) issue(`${l.line}: a first-year price is lower than the price`);
        for (const p of l.prices) if (p.minimumMinor !== undefined && (l.kind !== 'per_unit' || p.minimumMinor <= p.amountMinor)) issue(`${l.line}: only a per-unit price has a minimum, above the price of one`);
        if (l.pack && (l.kind !== 'flat' || l.plan !== undefined || !l.requires || l.trialDays !== undefined)) issue(`${l.line}: a pack is a flat line beside a plan, with no trial`);
        if (l.many && !l.pack) issue(`${l.line}: only a pack can be bought more than once`);
        if (l.line === setupFeeLine(a.app)) issue(`${l.line} is the operator's setup fee, not a line`);
        if (overlaps(l)) issue(`${l.line}: two prices in one currency and interval overlap`);
        for (const w of l.comesWith ?? []) {
          const target = lines.find((x) => x.line === w);
          if (!l.plan) issue(`${l.line}: only a plan has lines that come with it`);
          else if (target && (target.kind !== 'per_unit' || target.requires?.length !== 1 || target.requires[0] !== l.line)) issue(`${l.line}: ${w} must be a per-unit line that requires only ${l.line}`);
        }
        for (const other of [...(l.includes ?? []), ...(l.requires ?? []), ...(l.comesWith ?? [])]) if (!ids.has(other)) issue(`${l.line} names ${other}, which is not in the catalog`);
      }
  });

export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogLine = Line;
export type Price = z.infer<typeof priceSchema>;
export type App = (typeof APPS)[number];
export type Unit = (typeof UNITS)[number];
export type Interval = (typeof INTERVALS)[number];
