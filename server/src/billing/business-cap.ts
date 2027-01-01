import type { LimitsTable } from './plan-limits.js';
import { ENFORCED_BUSINESS_CAPS, PLAN_LIMITS, planOfTier } from './plans.js';

import type { Entitlement } from './entitlement.js';

/**
 * MUT-731 (ADR-284, brief §2 post-pass, Basel Q5): a person on Starter keeps one business active; the others they
 * created are READ_ONLY with `planLimit` (visible, exportable, nothing deleted). Pure: coverage.ts gathers the owner's
 * businesses and their choice, this decides, so the gate, /v1/me, /v1/billing and the agents all read one answer.
 *
 * Counted: the owner's own business profiles (every profile they created but their built-in personal one) whose
 * entitlement is Starter. A business covered by something else (Malafat, a grant or subscription tied to it) isn't
 * Starter's, so it neither counts nor turns read-only. The personal profile never counts.
 *
 * Which stay active: the businesses the person chose (`activeBusinessIds`), still theirs and still on Starter, up to
 * the cap. Nothing chosen (or nothing valid left): every counted business is read-only until they pick. No default.
 */

export interface OwnedBusiness {
  organizationId: string;
  ownerUserId: string;
}

export interface BusinessCapState {
  /** The plan's business count (1 on Starter). */
  cap: number;
  /** The owner's Starter businesses, in the order given. */
  businesses: string[];
  /** The ones kept active (a valid choice, at most `cap`); empty while the person has to pick. */
  active: string[];
  /** The ones read-only for the plan's count. */
  readOnly: string[];
  /** More businesses than the cap and no valid choice: the person must pick before anything else. */
  mustChoose: boolean;
}

/**
 * The cap of an entitlement's plan when the plan's business count is enforced; null otherwise. MUT-950 (AC4): `table` is
 * the HIGH-WATER table (billing/plan-limits.ts `highWaterOf`), the highest business count each plan ever had in force,
 * so lowering a plan's count blocks new businesses (profiles.ts uses the number in force) but never locks one that
 * exists. Without a table, the code values.
 */
export function enforcedBusinessCapOf(entitlement: Pick<Entitlement, 'tier' | 'state'>, enforced: ReadonlySet<string> = ENFORCED_BUSINESS_CAPS, table: LimitsTable = PLAN_LIMITS): number | null {
  if (entitlement.tier === null || entitlement.state !== 'ACTIVE') return null;
  const plan = planOfTier(entitlement.tier);
  if (!enforced.has(plan) || !Object.hasOwn(PLAN_LIMITS, plan)) return null;
  return table[plan as keyof LimitsTable].businesses;
}

/** One owner's businesses against the cap. `businesses` are already only the Starter-covered ones. */
export function businessCapStateOf(businesses: readonly string[], chosen: readonly string[] | null, cap: number): BusinessCapState {
  const all = [...businesses];
  if (all.length <= cap) return { cap, businesses: all, active: all, readOnly: [], mustChoose: false };
  const active = (chosen ?? []).filter((id, i, list) => all.includes(id) && list.indexOf(id) === i).slice(0, cap);
  const readOnly = all.filter((id) => !active.includes(id));
  return { cap, businesses: all, active, readOnly, mustChoose: active.length === 0 };
}

/**
 * Applies every owner's cap to `entitlements` (only the profiles present in the map change). `owned` lists each
 * owner's created businesses (personal profile excluded); `chosen` their `activeBusinessIds`.
 */
export function applyBusinessCap(
  entitlements: Map<string, Entitlement>,
  owned: readonly OwnedBusiness[],
  chosen: ReadonlyMap<string, readonly string[] | null>,
  enforced: ReadonlySet<string> = ENFORCED_BUSINESS_CAPS,
  table: LimitsTable = PLAN_LIMITS,
): Map<string, BusinessCapState> {
  const byOwner = new Map<string, string[]>();
  // MUT-734: one cap per owner (an owner's businesses share the plan that covers them: Starter's, or their subscription's).
  const capOf = new Map<string, number>();
  for (const { organizationId, ownerUserId } of owned) {
    const entitlement = entitlements.get(organizationId);
    const ownerCap = entitlement && cappedSource(entitlement) ? enforcedBusinessCapOf(entitlement, enforced, table) : null;
    if (ownerCap === null) continue;
    capOf.set(ownerUserId, Math.min(capOf.get(ownerUserId) ?? ownerCap, ownerCap));
    byOwner.set(ownerUserId, [...(byOwner.get(ownerUserId) ?? []), organizationId]);
  }
  const states = new Map<string, BusinessCapState>();
  for (const [owner, businesses] of byOwner) {
    const state = businessCapStateOf(businesses, chosen.get(owner) ?? null, capOf.get(owner)!);
    states.set(owner, state);
    for (const id of state.readOnly) {
      const entitlement = entitlements.get(id)!;
      entitlements.set(id, { ...entitlement, state: 'READ_ONLY', planLimit: true });
    }
  }
  return states;
}

/**
 * Starter's fallback only. BAR-76 (Basel, edge rules A, 2026-12-21): a paid plan never turns businesses read-only: a
 * person already past their paid plan's count keeps every business and only can't add one (POST /v1/profiles), and a
 * change down below the count is refused (billing-plan-change.ts), so no paid business is ever over the cap by choice.
 */
function cappedSource(entitlement: Entitlement): boolean {
  return entitlement.source === 'STARTER';
}

/**
 * MUT-2855 (ADR-839): which of one owner's businesses wait for a plan of their own while the owner's plan, pilot or trial
 * allows `cap`. `counted` are the ones that count against it, as POST /v1/profiles counts them; `open` has something of its
 * own (a grant), so it counts and never waits. Only a business made to be bought can wait, the
 * latest made first: one the owner already had is never turned read-only for a paid plan's count (BAR-76).
 */
export function waitingForOwnPlan(counted: readonly { organizationId: string; billedSeparatelyAt: Date | null; open: boolean }[], cap: number): string[] {
  const made = counted.flatMap((b) => (b.billedSeparatelyAt && !b.open ? [{ id: b.organizationId, at: b.billedSeparatelyAt.getTime() }] : []));
  return made.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id)).slice(0, Math.max(0, counted.length - cap)).map((b) => b.id);
}

/** MUT-2855: the business waits for its own bill, never used or not paid. */
export const waitsForItsBill = (entitlement: Pick<Entitlement, 'unpaid'> | undefined): boolean => entitlement?.unpaid === true;

/**
 * MUT-2554 (ADR-799): a business an app adds must not freeze the ones the person already uses. `existing` are the
 * businesses they had (Starter would count them), `cap` the free plan's count. Answers the choice to store before the
 * new one is added, or null to leave things as they are: they had none, were already past the count (that choice is
 * still theirs to make), or chose already.
 */
export function keepOpenChoice(existing: readonly string[], chosen: readonly string[], cap: number): string[] | null {
  if (existing.length === 0 || existing.length > cap) return null;
  return existing.every((id) => chosen.includes(id)) ? null : [...existing];
}

/** The wire shape (GET /v1/billing `activeBusinesses`, PUT /v1/billing/active-businesses). */
export function businessCapView(state: BusinessCapState) {
  return { cap: state.cap, active: state.active, readOnly: state.readOnly, mustChoose: state.mustChoose };
}
