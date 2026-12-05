import { DEFAULT_MOMENTS_BUDGET, type MomentsBudgetConfig } from './budget.js';
import { MOMENTS_CATALOG } from './catalog.js';
import { ladderFromCatalog, resolveLadder, type Ladder } from './ladder.js';

/** MUT-1224 (ADR-442): the server's moments settings, from MOMENTS_* (config.ts). */
export interface MomentsServerSettings {
  /** MOMENTS_ENGINE: the arbiter chooses; off = GET /v1/me/moments/next answers what the old rules would. */
  engine: boolean;
  budget: MomentsBudgetConfig;
  /** MUT-1229: the feature ladder (catalog + MOMENTS_LADDER_OVERRIDE). Absent = the catalog's own. */
  ladder?: Ladder;
}

/** The feature ladder these settings use. */
export function ladderOf(settings: Pick<MomentsServerSettings, 'ladder'>): Ladder {
  return settings.ladder ?? ladderFromCatalog(MOMENTS_CATALOG);
}

/** Off, with Basel's budget (2026-12-04): the default for tests and the portal's local mode. */
export const MOMENTS_OFF: MomentsServerSettings = { engine: false, budget: DEFAULT_MOMENTS_BUDGET };

/** The settings from the loaded config. */
export function momentsSettingsFrom(config: {
  MOMENTS_ENGINE: boolean;
  MOMENTS_INAPP_PER_WEEK: number;
  MOMENTS_INAPP_PER_DAY: number;
  MOMENTS_PUSH_PER_WEEK: number;
  MOMENTS_PUSH_PER_DAY: number;
  MOMENTS_ACCOUNTANT_SPENDS: boolean;
  MOMENTS_TIPS_MORE_PER_WEEK: number;
  MOMENTS_TIPS_NORMAL_PER_WEEK: number;
  MOMENTS_TIPS_FEWER_EVERY_DAYS: number;
  MOMENTS_LADDER_OVERRIDE?: string | undefined;
}, warn: (message: string) => void = () => undefined): MomentsServerSettings {
  const { ladder, problem } = resolveLadder(MOMENTS_CATALOG, config.MOMENTS_LADDER_OVERRIDE);
  if (problem) warn(`${problem}; using the catalog's ladder`);
  return {
    ladder,
    engine: config.MOMENTS_ENGINE,
    budget: {
      ...DEFAULT_MOMENTS_BUDGET,
      inAppPerWeek: config.MOMENTS_INAPP_PER_WEEK,
      inAppPerDay: config.MOMENTS_INAPP_PER_DAY,
      pushPerWeek: config.MOMENTS_PUSH_PER_WEEK,
      pushPerDay: config.MOMENTS_PUSH_PER_DAY,
      accountantSpends: config.MOMENTS_ACCOUNTANT_SPENDS,
      tips: {
        more: { count: config.MOMENTS_TIPS_MORE_PER_WEEK, days: 7 },
        normal: { count: config.MOMENTS_TIPS_NORMAL_PER_WEEK, days: 7 },
        fewer: { count: 1, days: config.MOMENTS_TIPS_FEWER_EVERY_DAYS },
        off: { count: 0, days: 7 },
      },
    },
  };
}
