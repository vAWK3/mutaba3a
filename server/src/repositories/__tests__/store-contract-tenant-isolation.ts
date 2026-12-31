import { beforeAll, describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';
import { MARK } from './tenant-isolation-values.js';
import { inputs, seedWorld, type World } from './tenant-isolation-world.js';
import { KNOWN_GAPS } from './tenant-isolation-lists.js';
import { PAPER_PROBES } from './tenant-isolation-paper-probes.js';
import type { Probe } from './tenant-isolation-probe.js';
import { LEDGER_PROBES } from './tenant-isolation-probes.js';
import { jsonOf, uuidsIn, type ReadRows, type Rows } from './tenant-isolation-rows.js';

export const PROBES: readonly Probe[] = [...LEDGER_PROBES, ...PAPER_PROBES];
export const titleOf = (probe: Probe): string => (probe.what ? `${probe.method} (${probe.what})` : probe.method);

const WORLDS = 6;

/**
 * MUT-2161: the store refuses another tenant on its own, below the routes. Each probe is made as organization B with
 * organization A's ids, then as A:
 *  - B gets nothing of A's back (no id, and for a read no name either);
 *  - no stored row of A's changes, appears or goes away;
 *  - no row B gains names a record of A's;
 *  - the same call as A works, which proves that the refusal came from the organization and not from a bad argument.
 */
export function describeTenantIsolationContract(name: 'Memory' | 'Prisma', makeStore: () => Promise<{ store: LedgerStore; readRows: ReadRows }>): void {
  type Settled = { ok: true; value: unknown } | { ok: false; error: unknown };
  const settle = (work: Promise<unknown>): Promise<Settled> => work.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
  const changed = (before: Rows, after: Rows) => [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key));

  interface Setup {
    store: LedgerStore;
    readRows: ReadRows;
    w: World;
    /** Both organizations' rows as the last call left them, so each probe reads them once. */
    rows: { a: Rows; b: Rows };
    /** A's ids as seeded: fixed here, since an attack that got through leaves some of them on B's rows. */
    idsOfA: ReadonlySet<string>;
  }
  const readBoth = async (readRows: ReadRows, w: World) => {
    const [a, b] = await readRows([w.A, w.B]);
    return { a: a!, b: b! };
  };
  async function setup(): Promise<Setup> {
    const made = await makeStore();
    const w = await seedWorld(made.store);
    const rows = await readBoth(made.readRows, w);
    const idsOfB = new Set([w.B, w.userB, ...[...rows.b.values()].flatMap(uuidsIn)]);
    return { ...made, w, rows, idsOfA: new Set([w.A, w.userA, ...[...rows.a.values()].flatMap(uuidsIn)].filter((id) => !idsOfB.has(id))) };
  }
  const callAs = (probe: Probe, s: LedgerStore, w: World, side: 'A' | 'B') => {
    const [org, user] = side === 'A' ? [w.A, w.userA] : [w.B, w.userB];
    return settle(Promise.resolve().then(() => probe.call({ s, w, org, user, make: inputs(org, user, side === 'A' ? MARK : 'Tenant B') })));
  };

  /** What B got out of A, or did to A. Empty when the store held. */
  async function attack(probe: Probe, on: Setup) {
    const { store, w, idsOfA } = on;
    const { a: beforeA, b: beforeB } = on.rows;
    const result = await callAs(probe, store, w, 'B');
    // A read's rows are compared once, after them all (below): one look at every table costs 30 ms on Postgres.
    if (probe.writes) on.rows = await readBoth(on.readRows, w);
    const { a: afterA, b: afterB } = on.rows;
    const echoed = new Set(probe.echoes?.(w) ?? []);
    const namesA = (text: string) => uuidsIn(text).some((id) => idsOfA.has(id));
    const returnsA = (text: string) => uuidsIn(text).some((id) => idsOfA.has(id) && !echoed.has(id));
    const found: string[] = [];
    if (result.ok && (returnsA(jsonOf(result.value)) || (!probe.writes && jsonOf(result.value).includes(MARK)))) found.push(`returned A's data: ${jsonOf(result.value).slice(0, 600)}`);
    for (const key of changed(beforeA, afterA)) found.push(`changed A's row ${key}: ${beforeA.get(key) ?? '(none)'} -> ${afterA.get(key) ?? '(gone)'}`);
    for (const key of changed(beforeB, afterB)) if (namesA(afterB.get(key) ?? '')) found.push(`wrote a row of B's that names A's record ${key}: ${afterB.get(key)}`);
    return { found, result, wroteOwn: changed(beforeB, afterB).length > 0 };
  }

  /** The same call as A: it must work, and give or change something that the attack didn't. Answers what is wrong with it. */
  async function control(probe: Probe, on: Setup, attacked: Settled): Promise<string | null> {
    const before = on.rows.a;
    const result = await callAs(probe, on.store, on.w, 'A');
    if (probe.writes) on.rows = await readBoth(on.readRows, on.w);
    if (!result.ok) return `the same call as A failed: ${String(result.error)}`;
    const effect = probe.writes ? changed(before, on.rows.a).length > 0 : !attacked.ok || jsonOf(result.value) !== jsonOf(attacked.value);
    return effect ? null : `the same call as A ${probe.writes ? 'changed nothing' : 'reads the same as B’s'}: ${jsonOf(result.value).slice(0, 400)}`;
  }

  describe(`${name} tenant isolation (MUT-2161)`, () => {
    let attacked: Setup;
    /**
     * Where writes are made as A, taken in turn, since a world takes over a second to seed on Postgres. A write that
     * fails on what an earlier one did (its record is gone, its version moved) is made again on a new world.
     */
    let worked: Setup[];
    let turn = 0;
    beforeAll(async () => {
      attacked = await setup();
      worked = await Promise.all(Array.from({ length: WORLDS }, setup));
    }, 60_000);

    const attackTest = (probe: Probe) => {
      const title = titleOf(probe);
      const known = KNOWN_GAPS[title];
      const gap = known && (known.only === undefined || known.only === name);
      it(gap ? `${title}: KNOWN GAP` : title, async () => {
        const { found, result, wroteOwn } = await attack(probe, attacked);
        if (gap) {
          expect(found, `${title} holds now: delete it from KNOWN_GAPS`).not.toEqual([]);
          expect(found.filter((f) => f.startsWith("changed A's row")), `${title} may only point at A's record, never change it`).toEqual([]);
        } else expect(found, `${title} reaches another tenant's data`).toEqual([]);
        if (probe.provedByOwn) {
          expect(result.ok && wroteOwn, `${title} proves nothing: B’s own call changed nothing`).toBe(true);
          return;
        }
        const slot = turn++ % WORLDS;
        let wrong = await control(probe, probe.writes ? worked[slot]! : attacked, result);
        if (wrong && probe.writes) wrong = await control(probe, (worked[slot] = await setup()), result);
        expect(wrong, `${title} proves nothing`).toBeNull();
      }, 30_000);
    };

    // Reads first: an attack that writes may leave a row of B's own, which the reads after it would see.
    PROBES.filter((p) => !p.writes).forEach(attackTest);
    it('no read changed a row of either organization', async () => {
      const after = await readBoth(attacked.readRows, attacked.w);
      expect(changed(attacked.rows.a, after.a)).toEqual([]);
      expect(changed(attacked.rows.b, after.b)).toEqual([]);
    });
    // Known gaps last: what they leave on B's rows names A's records.
    const isGap = (p: Probe) => titleOf(p) in KNOWN_GAPS;
    PROBES.filter((p) => p.writes && !isGap(p)).forEach(attackTest);
    PROBES.filter((p) => p.writes && isGap(p)).forEach(attackTest);
  });
}
