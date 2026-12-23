import { FEATURE_CATALOG } from '../prompts/feature-catalog.js';
import type { LedgerStore, MomentEventRecord, ProductNewsIssueRecord } from '../repositories/ports.js';
import { MOMENTS_CATALOG, type MomentsCatalog } from './catalog.js';
import { weeklyGuideFeature } from './ledger.js';

/**
 * MUT-1233 (epic MUT-1222): a discovery tip for a feature the month's product-news email introduces waits `newsHoldDays` (catalog,
 * 5) after the issue was sent, so the email says it first and the tip does not repeat it the same morning. Pure: the sent issues in,
 * the catalog ids still on hold out. Only SENT issues hold (a draft or approved one has not told anyone anything yet).
 * MUT-2053: a weekly guide mail holds its feature's tip the same way, for the person it went to.
 */
const DAY_MS = 86_400_000;

export function heldByNews(issues: readonly Pick<ProductNewsIssueRecord, 'status' | 'sentAt' | 'features'>[], now: Date, catalog: MomentsCatalog = MOMENTS_CATALOG): Set<string> {
  const held = new Set<string>();
  for (const issue of issues) {
    if (issue.status !== 'SENT' || issue.sentAt === null) continue;
    for (const feature of issue.features) {
      const momentId = FEATURE_CATALOG.find((f) => f.id === feature)?.momentId;
      const days = catalog.moments.find((m) => m.id === momentId)?.newsHoldDays;
      if (momentId && days !== undefined && now.getTime() < issue.sentAt.getTime() + days * DAY_MS) held.add(momentId);
    }
  }
  return held;
}

/** The tips a weekly guide mail holds: `rows` are the person's ledger. */
export function heldByGuides(rows: readonly Pick<MomentEventRecord, 'momentId' | 'kind' | 'meta' | 'at'>[], now: Date, catalog: MomentsCatalog = MOMENTS_CATALOG): Set<string> {
  const held = new Set<string>();
  for (const row of rows) {
    const feature = weeklyGuideFeature(row)?.feature;
    if (!feature) continue;
    for (const m of catalog.moments) if (m.newsHoldDays !== undefined && m.ladder?.usedWhen === feature && now.getTime() < row.at.getTime() + m.newsHoldDays * DAY_MS) held.add(m.id);
  }
  return held;
}

/** The longest hold any catalog moment asks for: how far back sent issues can still matter. */
export function longestNewsHoldDays(catalog: MomentsCatalog = MOMENTS_CATALOG): number {
  return catalog.moments.reduce((max, m) => Math.max(max, m.newsHoldDays ?? 0), 0);
}

/** The moments on hold for the person now, from the store (two indexed reads: a few sent issues, their last days in the ledger). */
export async function heldByNewsOf(store: Pick<LedgerStore, 'productNews' | 'moments'>, userId: string, now: Date, catalog: MomentsCatalog = MOMENTS_CATALOG): Promise<Set<string>> {
  const days = longestNewsHoldDays(catalog);
  if (days === 0) return new Set();
  const since = new Date(now.getTime() - days * DAY_MS);
  const [issues, rows] = await Promise.all([store.productNews.sentSince(since), store.moments.eventsOf(userId, since)]);
  return new Set([...heldByNews(issues, now, catalog), ...heldByGuides(rows, now, catalog)]);
}
