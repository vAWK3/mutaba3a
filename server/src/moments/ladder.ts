import { z } from 'zod';
import type { MomentsCatalog } from './catalog.js';

/**
 * MUT-1229 (epic MUT-1222, ADR-441): the feature ladder. The discovery moment offered is the first unlocked feature the
 * person has not used: each rung is a catalog moment with `after` prerequisites (facts the person has reached) and
 * `usedWhen` (the feature they already use). Pure: no clock, no store. `eligibility.ts` asks it which feature tip comes
 * next; the budget and the Tips level (`choose.ts`) still decide whether any shows.
 *
 * Order and prerequisites are server config: `catalog.json` carries the defaults, `MOMENTS_LADDER_OVERRIDE` (JSON, see
 * `resolveLadder`) replaces them without an app release. A bad override is logged and ignored.
 */

/** Facts a prerequisite may name. Counts only; `vatPeriodDueInDays` is null with no VAT period on any owned profile. */
export const LADDER_FACTS = ['entries', 'phoneEntries', 'periodsClosed', 'vatPeriodDueInDays'] as const;
export type LadderFact = (typeof LADDER_FACTS)[number];
export interface LadderFacts {
  /** The person's own expenses typed in by hand (no receipt filed), ever, across the profiles they own. */
  entries: number;
  /** Their own money entries from the phone's capture surfaces (app, share, widget, quick action, Siri), ever. */
  phoneEntries: number;
  /** Periods closed or marked done across the profiles they own. */
  periodsClosed: number;
  /** Days to the nearest records-due date of a VAT period on a profile they own; null with none. */
  vatPeriodDueInDays: number | null;
}

/** Features a person can already be using (`usedWhen`). MUT-2053: the last five are taught by the weekly guide mail only; no tip sits on them. */
export const USED_FEATURES = ['scan', 'bankTexts', 'portal', 'accountantAccess', 'widgets', 'malafat', 'coOwners', 'taxAuthority', 'claude', 'invoicing', 'emailReceipts', 'clients', 'payments', 'bills', 'conversions'] as const;
export type UsedFeature = (typeof USED_FEATURES)[number];

export interface LadderCondition {
  fact: LadderFact;
  op: '>=' | '<=';
  value: number;
}

const CONDITION = new RegExp(`^(${LADDER_FACTS.join('|')})(>=|<=)(\\d{1,5})$`);

/** `entries>=5` → a condition; null when the text is not one. */
export function parseCondition(text: string): LadderCondition | null {
  const match = CONDITION.exec(text);
  return match ? { fact: match[1] as LadderFact, op: match[2] as '>=' | '<=', value: Number(match[3]) } : null;
}

export function conditionHolds(condition: LadderCondition, facts: LadderFacts): boolean {
  const have = facts[condition.fact];
  if (have === null) return false;
  return condition.op === '>=' ? have >= condition.value : have <= condition.value;
}

const AfterSchema = z.array(z.string().refine((text) => parseCondition(text) !== null, 'a prerequisite is <fact><>=|<=><number>, e.g. entries>=5'));

export const LadderRuleSchema = z.object({ after: AfterSchema, usedWhen: z.enum(USED_FEATURES).optional() }).strict();
export type LadderRule = z.infer<typeof LadderRuleSchema>;

export interface LadderRung {
  /** The catalog moment id. */
  id: string;
  after: readonly string[];
  usedWhen: UsedFeature | null;
}
/** In order: the first rung that is unlocked, unused and available wins. */
export type Ladder = readonly LadderRung[];

export function rungUnlocked(rung: LadderRung, facts: LadderFacts): boolean {
  return rung.after.every((text) => {
    const condition = parseCondition(text);
    return condition !== null && conditionHolds(condition, facts);
  });
}

/**
 * The moment id the ladder offers next, or null. `among` is the set of moments that are otherwise eligible (due, trigger
 * met); null means every rung. A rung whose prerequisites are not met never comes (AC1), a rung whose feature is already
 * used never comes (AC2).
 */
export function nextOnLadder(facts: LadderFacts, ladder: Ladder, used: ReadonlySet<UsedFeature>, among: ReadonlySet<string> | null = null): string | null {
  for (const rung of ladder) {
    if (among && !among.has(rung.id)) continue;
    if (rung.usedWhen && used.has(rung.usedWhen)) continue;
    if (!rungUnlocked(rung, facts)) continue;
    return rung.id;
  }
  return null;
}

/** The catalog's own ladder: the moments that carry a `ladder`, in catalog order. */
export function ladderFromCatalog(catalog: MomentsCatalog): Ladder {
  return catalog.moments.flatMap((m) => (m.ladder ? [{ id: m.id, after: [...m.ladder.after], usedWhen: m.ladder.usedWhen ?? null }] : []));
}

const OverrideSchema = z
  .object({
    /** Rung ids in the order they should be offered; rungs not listed follow in catalog order. */
    order: z.array(z.string()).optional(),
    /** Per rung: replaces its `after` and/or `usedWhen`. */
    rungs: z.record(z.string(), z.object({ after: AfterSchema, usedWhen: z.enum(USED_FEATURES).nullable() }).partial().strict()).optional(),
  })
  .strict();

export interface LadderOverrideResult {
  ladder: Ladder;
  /** Why the override was ignored; null when none was given or it applied. */
  problem: string | null;
}

/**
 * The catalog's ladder with `MOMENTS_LADDER_OVERRIDE` applied. Example:
 * `{"order":["tip.portal","tip.scan"],"rungs":{"tip.scan":{"after":["entries>=8"]}}}`. Bad JSON, an unknown rung or a bad
 * prerequisite leaves the catalog's ladder as it is and returns the reason, so a typo never turns the tips off.
 */
export function resolveLadder(catalog: MomentsCatalog, overrideJson: string | undefined | null): LadderOverrideResult {
  const base = ladderFromCatalog(catalog);
  if (overrideJson === undefined || overrideJson === null || overrideJson.trim() === '') return { ladder: base, problem: null };
  let raw: unknown;
  try {
    raw = JSON.parse(overrideJson);
  } catch {
    return { ladder: base, problem: 'MOMENTS_LADDER_OVERRIDE is not valid JSON' };
  }
  const parsed = OverrideSchema.safeParse(raw);
  if (!parsed.success) return { ladder: base, problem: `MOMENTS_LADDER_OVERRIDE: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}` };
  const known = new Set(base.map((r) => r.id));
  const named = [...(parsed.data.order ?? []), ...Object.keys(parsed.data.rungs ?? {})];
  const unknown = named.filter((id) => !known.has(id));
  if (unknown.length > 0) return { ladder: base, problem: `MOMENTS_LADDER_OVERRIDE names moments that are not on the ladder: ${[...new Set(unknown)].join(', ')}` };
  const byId = new Map(base.map((r) => [r.id, r]));
  const ordered = [...new Set([...(parsed.data.order ?? []), ...base.map((r) => r.id)])];
  const ladder = ordered.map((id) => {
    const rung = byId.get(id)!;
    const change = parsed.data.rungs?.[id];
    return { id, after: change?.after ?? rung.after, usedWhen: change && 'usedWhen' in change ? (change.usedWhen ?? null) : rung.usedWhen };
  });
  return { ladder, problem: null };
}
