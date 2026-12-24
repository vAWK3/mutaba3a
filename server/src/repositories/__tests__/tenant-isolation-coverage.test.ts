import { describe, expect, it } from 'vitest';
import { STORE_ACCESS } from '../../auth/store-guard.js';
import { PROBES, titleOf } from './store-contract-tenant-isolation.js';
import { CALLER_CHECKS, KNOWN_GAPS, NOT_AN_ORGANIZATIONS, NOT_EXERCISED, NOT_EXERCISED_COUNT, OPERATOR_ONLY, type Listed } from './tenant-isolation-lists.js';

/** MUT-2161: every store method is either attacked by a probe or on a list with its reason. STORE_ACCESS names them all: the compiler keeps it complete. */
const namesOf = (listed: readonly Listed[]) => listed.flatMap((l) => l.methods);
const accessOf = new Map<string, unknown>(Object.entries(STORE_ACCESS).flatMap(([repo, methods]) => Object.entries(methods).map(([method, access]) => [`${repo}.${method}`, access] as const)));
const LISTS = { OPERATOR_ONLY, NOT_AN_ORGANIZATIONS, CALLER_CHECKS, NOT_EXERCISED };
const exercised = new Set(PROBES.map((p) => p.method));

function unclassified(methods: Iterable<string>): string[] {
  const known = new Set([...exercised, ...Object.values(LISTS).flatMap(namesOf)]);
  return [...methods]
    .filter((m) => !known.has(m))
    .map((m) => `${m} is a new store method. Add a probe for it in tenant-isolation-probes.ts (or -paper-probes.ts): the call as another organization must find, change and return nothing. Only a method that no organization's caller reaches goes in tenant-isolation-lists.ts, with its reason. NOT_EXERCISED takes no new entries.`);
}

describe('tenant isolation coverage (MUT-2161)', () => {
  it('every store method is exercised or listed', () => {
    expect(unclassified(accessOf.keys())).toEqual([]);
  });

  it('a method nobody classified fails, and the message says what to do', () => {
    expect(unclassified([...accessOf.keys(), 'customers.somethingNew'])).toEqual([expect.stringMatching(/^customers\.somethingNew is a new store method\. Add a probe/)]);
  });

  it('each method has one place, and every name is a store method', () => {
    const names = [...exercised, ...Object.values(LISTS).flatMap(namesOf)];
    expect(names.filter((n, i) => names.indexOf(n) !== i), 'listed twice, or listed and exercised: keep the probe').toEqual([]);
    expect(names.filter((n) => !accessOf.has(n)), 'no longer a store method: delete it').toEqual([]);
  });

  it('OPERATOR_ONLY holds only what the guard refuses to every principal', () => {
    expect(namesOf(OPERATOR_ONLY).filter((m) => accessOf.get(m) !== 'operator'), 'a principal reaches it now: it needs a probe').toEqual([]);
  });

  it('NOT_EXERCISED only shrinks', () => {
    expect(namesOf(NOT_EXERCISED).length, 'more than the pin: write a probe instead. Fewer: lower NOT_EXERCISED_COUNT').toBe(NOT_EXERCISED_COUNT);
  });

  it('every entry and every known gap gives its reason, and every gap is a probe', () => {
    for (const listed of Object.values(LISTS).flat()) expect(listed.reason.length, listed.methods.join(', ')).toBeGreaterThan(20);
    const titles = PROBES.map(titleOf);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i), 'two probes with one title').toEqual([]);
    for (const [title, gap] of Object.entries(KNOWN_GAPS)) {
      expect(titles, 'a gap names its probe').toContain(title);
      expect(gap.why.length, title).toBeGreaterThan(20);
    }
  });
});
