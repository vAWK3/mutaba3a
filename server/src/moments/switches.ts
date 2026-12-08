import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1224 (ADR-442): the operator's switches, read through a 60-second in-process cache, so the arbiter costs no extra
 * query on most calls and a switch reaches every instance within a minute (AC5). A switch set on this instance is seen
 * at once.
 */
export const SWITCH_CACHE_MS = 60_000;

export class MomentSwitchCache {
  #off: ReadonlySet<string> | null = null;
  #readAt = 0;

  async off(store: Pick<LedgerStore, 'moments'>, now: Date): Promise<ReadonlySet<string>> {
    if (this.#off && now.getTime() - this.#readAt < SWITCH_CACHE_MS && now.getTime() >= this.#readAt) return this.#off;
    const rows = await store.moments.switches();
    this.#off = new Set(rows.filter((r) => !r.enabled).map((r) => r.momentId));
    this.#readAt = now.getTime();
    return this.#off;
  }

  invalidate(): void {
    this.#off = null;
  }
}
