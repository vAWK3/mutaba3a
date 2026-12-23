import type { ServerEvents } from '../analytics/server-events.js';
import type { Logger } from '../logger.js';
import type { SyncResult } from './engine.js';

/** MUT-1282: `gl_entry_posted`, once per kind and source type in a write. Records left without a rate are only logged. */
export function reportPosted(result: SyncResult, events: ServerEvents, logger: Pick<Logger, 'warn'>): void {
  const counts = new Map<string, { kind: string; source_type: string; entries: number }>();
  for (const { kind, sourceType } of result.posted) {
    const key = `${kind}:${sourceType}`;
    const row = counts.get(key) ?? { kind: kind.toLowerCase(), source_type: sourceType, entries: 0 };
    row.entries += 1;
    counts.set(key, row);
  }
  for (const row of counts.values()) events.emit('gl_entry_posted', row);
  if (result.withoutRate.length > 0) logger.warn({ code: 'gl_no_rate', sourceTypes: [...new Set(result.withoutRate.map((r) => r.type))] }, 'records left out of the books: no exchange rate stored');
}
