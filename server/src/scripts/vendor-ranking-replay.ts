import { DEFAULT_RANK_OPTIONS, rankVendors, type RankRow, type RankTuning, type RankVendor } from '../vendors/ranking.js';
import { syntheticProfiles, type SyntheticProfile } from '../vendors/__fixtures__/synthetic-history.js';

/**
 * MUT-1028 (ADR-525): replays a profile's expenses in order, ranking each one's vendor from the history strictly
 * before it, to measure how often the vendor is first (top-1) or among the first three (top-3):
 *
 *   A  recent only (today's list)
 *   B  recency-weighted frequency
 *   C  B + weekday + hour
 *   D  C + amount closeness
 *
 *   npx tsx src/scripts/vendor-ranking-replay.ts --synthetic [--seed 7 --profiles 20]
 *   DATABASE_URL=… npx tsx src/scripts/vendor-ranking-replay.ts --profile <organizationId>   (read-only)
 *
 * Output is aggregate rates and counts only: never a vendor id, a name or an amount.
 */

export const REPLAY_WARMUP = 8;
export const HISTORY_BUCKETS = [
  { label: '8-15', from: 8, to: 15 },
  { label: '16-30', from: 16, to: 30 },
  { label: '31+', from: 31, to: Infinity },
] as const;
export const TAU_GRID = [30, 45, 90] as const;
export const WEIGHT_GRID = [0, 0.5, 1] as const;
/** A grid row replaces a default only when it beats it by this many points of top-3 (ADR-525). */
export const MIN_GAIN_POINTS = 2;

export type RankingId = 'A' | 'B' | 'C' | 'D';

export function tuningFor(id: RankingId, base: RankTuning): RankTuning {
  switch (id) {
    case 'A':
      return { ...base, coldStart: Number.MAX_SAFE_INTEGER };
    case 'B':
      return { ...base, wWeekday: 0, wHour: 0, wAmount: 0 };
    case 'C':
      return { ...base, wAmount: 0 };
    case 'D':
      return base;
  }
}

export interface Tally {
  total: number;
  top1: number;
  top3: number;
}

const emptyTally = (): Tally => ({ total: 0, top1: 0, top3: 0 });
export const rate = (n: number, total: number) => (total === 0 ? 0 : (100 * n) / total);

function add(into: Tally, rank: number): void {
  into.total++;
  if (rank === 0) into.top1++;
  if (rank >= 0 && rank < 3) into.top3++;
}

/** Replays one profile under `tuning`; `onResult` gets each evaluated expense's history size and its vendor's rank (-1 = not suggestible). */
export function replayProfile(profile: SyntheticProfile, tuning: RankTuning, onResult: (historySize: number, rank: number) => void): void {
  const { rows } = profile;
  const live = new Set(rows.flatMap((r) => (r.categoryId ? [r.categoryId] : [])));
  const history: RankRow[] = [];
  const vendors = new Map<string, RankVendor>();
  for (const row of rows) {
    if (history.length >= REPLAY_WARMUP) {
      const result = rankVendors(history, { entryDate: row.occurredOn, amountMinor: row.amountMinor, currency: row.currency, timezone: profile.timezone }, row.createdAt, [...vendors.values()], { ...tuning, liveCategoryIds: live });
      onResult(history.length, result.items.findIndex((i) => i.vendorId === row.vendorId));
    }
    history.push(row);
    vendors.set(row.vendorId, { id: row.vendorId, lastUsedAt: row.createdAt, lastCurrency: row.currency, lastCategoryId: row.categoryId });
  }
}

export interface RankingReport {
  id: RankingId;
  overall: Tally;
  byHistory: Record<string, Tally>;
}

export interface GridRow {
  tauDays: number;
  wWeekday: number;
  wHour: number;
  wAmount: number;
  tally: Tally;
}

export interface ReplayReport {
  profiles: number;
  evaluated: number;
  rankings: RankingReport[];
  grid: GridRow[];
  best: GridRow;
  defaults: GridRow;
}

function bucketOf(size: number): string {
  return HISTORY_BUCKETS.find((b) => size >= b.from && size <= b.to)!.label;
}

export function runReplay(profiles: readonly SyntheticProfile[], base: RankTuning = DEFAULT_RANK_OPTIONS, options: { grid?: boolean } = {}): ReplayReport {
  const rankings: RankingReport[] = (['A', 'B', 'C', 'D'] as const).map((id) => {
    const report: RankingReport = { id, overall: emptyTally(), byHistory: Object.fromEntries(HISTORY_BUCKETS.map((b) => [b.label, emptyTally()])) };
    for (const profile of profiles) {
      replayProfile(profile, tuningFor(id, base), (size, rank) => {
        add(report.overall, rank);
        add(report.byHistory[bucketOf(size)]!, rank);
      });
    }
    return report;
  });

  const grid: GridRow[] = [];
  for (const tauDays of options.grid === false ? [base.tauDays] : TAU_GRID) {
    for (const wWeekday of options.grid === false ? [base.wWeekday] : WEIGHT_GRID) {
      for (const wHour of options.grid === false ? [base.wHour] : WEIGHT_GRID) {
        for (const wAmount of options.grid === false ? [base.wAmount] : WEIGHT_GRID) {
          const tally = emptyTally();
          for (const profile of profiles) replayProfile(profile, { ...base, tauDays, wWeekday, wHour, wAmount }, (_size, rank) => add(tally, rank));
          grid.push({ tauDays, wWeekday, wHour, wAmount, tally });
        }
      }
    }
  }
  const same = (g: GridRow) => g.tauDays === base.tauDays && g.wWeekday === base.wWeekday && g.wHour === base.wHour && g.wAmount === base.wAmount;
  const defaults = grid.find(same) ?? grid[0]!;
  const best = grid.reduce((a, b) => (b.tally.top3 > a.tally.top3 ? b : a));
  return { profiles: profiles.length, evaluated: rankings[0]!.overall.total, rankings, grid, best, defaults };
}

const pct = (t: Tally, key: 'top1' | 'top3') => rate(t[key], t.total).toFixed(1);

export function formatReport(report: ReplayReport): string {
  const lines: string[] = [];
  lines.push(`profiles ${report.profiles}, evaluated expenses ${report.evaluated}`);
  lines.push('', '| ranking | top-1 % | top-3 % |', '|---|---|---|');
  for (const r of report.rankings) lines.push(`| ${r.id} | ${pct(r.overall, 'top1')} | ${pct(r.overall, 'top3')} |`);
  lines.push('', `| history size | n | ${report.rankings.map((r) => `${r.id} top-3 %`).join(' | ')} |`, `|---|---|${report.rankings.map(() => '---').join('|')}|`);
  for (const b of HISTORY_BUCKETS) lines.push(`| ${b.label} | ${report.rankings[0]!.byHistory[b.label]!.total} | ${report.rankings.map((r) => pct(r.byHistory[b.label]!, 'top3')).join(' | ')} |`);
  const row = (label: string, g: GridRow) => `| ${label} | ${g.tauDays} | ${g.wWeekday} | ${g.wHour} | ${g.wAmount} | ${pct(g.tally, 'top1')} | ${pct(g.tally, 'top3')} |`;
  lines.push('', '| grid row | tau | w weekday | w hour | w amount | top-1 % | top-3 % |', '|---|---|---|---|---|---|---|', row('defaults', report.defaults), row('best top-3', report.best));
  const gain = rate(report.best.tally.top3, report.best.tally.total) - rate(report.defaults.tally.top3, report.defaults.tally.total);
  lines.push('', `best minus defaults: ${gain.toFixed(1)} points top-3 (a default changes only at ${MIN_GAIN_POINTS} or more)`);
  return lines.join('\n');
}

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function loadStoreProfile(organizationId: string): Promise<SyntheticProfile> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('vendor-ranking-replay: DATABASE_URL is not set');
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    if (!org) throw new Error('vendor-ranking-replay: no such profile');
    const found = await db.expense.findMany({
      where: { organizationId, deletedAt: null, vendorId: { not: null } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { vendorId: true, occurredOn: true, occurredTime: true, createdAt: true, amountMinor: true, currency: true, categoryId: true },
    });
    const rows: RankRow[] = found.map((e) => ({ vendorId: e.vendorId!, occurredOn: e.occurredOn, occurredTime: e.occurredTime, createdAt: e.createdAt, amountMinor: e.amountMinor, currency: e.currency, categoryId: e.categoryId }));
    return { timezone: org.timezone, rows };
  } finally {
    await db.$disconnect();
  }
}

const isMain = process.argv[1]?.endsWith('vendor-ranking-replay.ts') || process.argv[1]?.endsWith('vendor-ranking-replay.js');
if (isMain) {
  const profileId = argValue('--profile');
  const profiles = profileId ? [await loadStoreProfile(profileId)] : syntheticProfiles(Number(argValue('--seed') ?? 7), Number(argValue('--profiles') ?? 20));
  console.log(formatReport(runReplay(profiles)));
}
