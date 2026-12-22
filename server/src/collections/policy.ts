import { issuerPackOf } from '../issuing/issuer-pack.js';
import type { LedgerStore } from '../repositories/ports.js';
import { COLLECTION_LEVELS, COLLECTION_STAGES, type CollectionLevel, type CollectionPolicyRecord, type CollectionStageRule } from './records.js';
import type { CollectionsRules } from './rules.js';

/**
 * MUT-2322 (plan T2): a profile's collection policy: its own row over its jurisdiction pack's defaults, field by field
 * (a null field, or no row, reads the pack). A profile whose pack has no collection rules has no policy (null).
 */
export interface EffectivePolicy {
  rules: CollectionsRules;
  stages: readonly CollectionStageRule[];
  minDaysBetweenSteps: number;
  autoStart: boolean;
  /** MUT-2338: the level of a customer with none of their own. */
  defaultLevel: CollectionLevel;
  /** The stored row (null = the pack's defaults throughout); its version is 1 when there is none. */
  record: CollectionPolicyRecord | null;
  version: number;
}

export function mergePolicy(rules: CollectionsRules, record: CollectionPolicyRecord | null): EffectivePolicy {
  return {
    rules,
    stages: record?.stages ?? rules.stages,
    minDaysBetweenSteps: record?.minDaysBetweenSteps ?? rules.minDaysBetweenSteps,
    autoStart: record?.autoStart ?? false,
    defaultLevel: record?.defaultLevel ?? rules.defaultLevel,
    record,
    version: record?.version ?? 1,
  };
}

/** MUT-2338: a customer's level and where it comes from (their own, or the policy's default). */
export interface CustomerLevel {
  level: CollectionLevel;
  levelSource: 'customer' | 'default';
}

export function levelOf(stored: string | null, policy: Pick<EffectivePolicy, 'defaultLevel'>): CustomerLevel {
  const own = COLLECTION_LEVELS.find((l) => l === stored);
  return own ? { level: own, levelSource: 'customer' } : { level: policy.defaultLevel, levelSource: 'default' };
}

export async function effectivePolicyOf(store: Pick<LedgerStore, 'issuing' | 'collectionPolicies'>, organizationId: string): Promise<EffectivePolicy | null> {
  const [pack, record] = await Promise.all([issuerPackOf(store, organizationId), store.collectionPolicies.get(organizationId)]);
  return pack.collections ? mergePolicy(pack.collections, record) : null;
}

/** Limits on a profile's own stages (validation, not law): offsets within a year, pay-by within 90 days. */
export const STAGE_OFFSET_MAX = 365;
export const STAGE_DEADLINE_MAX = 90;
export const SPACING_MAX = 60;

/** Why a profile's stages are refused, or null: at least one, each key once, in the fixed order, offsets rising. */
export function stagesProblem(stages: readonly CollectionStageRule[]): string | null {
  if (stages.length === 0) return 'Keep at least one step';
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i]!;
    const prev = stages[i - 1];
    if (prev && COLLECTION_STAGES.indexOf(s.key) <= COLLECTION_STAGES.indexOf(prev.key)) return 'Steps go in the order friendly, firm, final, prelegal, each once';
    if (prev && s.offsetDays <= prev.offsetDays) return 'Each step comes later than the one before';
  }
  return null;
}
