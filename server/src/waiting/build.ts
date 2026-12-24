import { SOURCE_BUDGET_MS, SourceTimeout, withBudget } from '../home/payload.js';
import { WAITING_SOURCES, type WaitingGroup, type WaitingPayload, type WaitingSource, type WaitingSourceId } from './types.js';

export interface WaitingDeps {
  budgetMs?: number;
  /** Told the source's name only: no ids, names or amounts reach the log or Sentry. */
  onSourceFailed?: (source: WaitingSourceId, reason: 'error' | 'timeout', err: unknown) => void;
}

const ORDER = new Map(WAITING_SOURCES.map((id, i) => [id, i]));

/**
 * MUT-2542: every open source at once, each under Home's budget. One that fails or runs late is named in `failed` and the
 * rest are answered: a slow list never hides the others, and its zero is never mistaken for "nothing waits".
 */
export async function buildWaiting<Ctx extends { now: Date }>(ctx: Ctx, sources: readonly WaitingSource<Ctx>[], deps: WaitingDeps = {}): Promise<WaitingPayload> {
  const open = sources.filter((s) => s.open(ctx));
  const results = await Promise.all(
    open.map(async (source): Promise<WaitingGroup | null> => {
      try {
        return { source: source.id, filter: source.filter, ...(await withBudget(source.find(ctx), deps.budgetMs ?? SOURCE_BUDGET_MS)) };
      } catch (err) {
        deps.onSourceFailed?.(source.id, err instanceof SourceTimeout ? 'timeout' : 'error', err);
        return null;
      }
    }),
  );
  const failed = open.filter((_, i) => results[i] === null).map((s) => ({ source: s.id, filter: s.filter }));
  const groups = results.filter((g): g is WaitingGroup => g !== null && g.count > 0).sort((a, b) => ORDER.get(a.source)! - ORDER.get(b.source)!);
  return { status: failed.length > 0 ? 'partial' : 'ok', failed, total: groups.reduce((sum, g) => sum + g.count, 0), groups, generatedAt: ctx.now.toISOString() };
}
