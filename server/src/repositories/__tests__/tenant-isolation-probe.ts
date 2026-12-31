import type { LedgerStore } from '../ports.js';
import type { World, inputs } from './tenant-isolation-world.js';

/**
 * MUT-2161: one call per repository method, naming organization A's records. The walk first makes it as organization B
 * (`org`, `user` and `make` are B's) and then as A, where the same call must work.
 */
export interface Call {
  s: LedgerStore;
  /** The organization calling: B in the attack, A in the control. */
  org: string;
  user: string;
  make: ReturnType<typeof inputs>;
  w: World;
}
export interface Probe {
  /** `repository.method`, as in STORE_ACCESS. */
  method: string;
  /** What the call reaches for, when a method has more than one probe. */
  what?: string;
  writes: boolean;
  /** A's ids the call itself carries and a refusal names back ("no such bill X"): the only ones B may see. */
  echoes?: (w: World) => string[];
  /** The call writes only in a state A is past: B's own call, the attack, is then the proof that it works. */
  provedByOwn?: boolean;
  call: (c: Call) => Promise<unknown>;
}

/** Collects one file's probes: `read` for a method that only reads, `write` for one that may change a row. */
export function collector() {
  const probes: Probe[] = [];
  const read = (method: string, call: Probe['call'], echoes?: Probe['echoes']) => probes.push({ method, writes: false, call, ...(echoes ? { echoes } : {}) });
  const write = (method: string, call: Probe['call'], what?: string, echoes?: Probe['echoes']) => probes.push({ method, writes: true, call, ...(what ? { what } : {}), ...(echoes ? { echoes } : {}) });
  const writeOwn = (method: string, call: Probe['call']) => probes.push({ method, writes: true, call, provedByOwn: true });
  return { probes, read, write, writeOwn };
}
