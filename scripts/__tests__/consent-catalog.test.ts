// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * MUT-1112 (epic MUT-1110, ADR-386): `server/src/consent/catalog.json` is the one consent catalog. The portal imports it
 * and the phone keeps a byte-identical copy (`assets/consent/catalog.json` in mutaba3a-flutter, MUT-1113) pinned by the
 * same sha256 as below. The shared re-ask case table travels with it the same way. How to change either:
 * `docs/consent/README.md`.
 */
const CATALOG_PATH = 'server/src/consent/catalog.json';
const CASES_PATH = 'server/src/consent/__tests__/fixtures/reask-cases.json';

/**
 * sha256 of catalog.json per catalog `version`. Append-only: changing the catalog means bumping its version and adding a
 * row, so the phone's pinned copy can't silently differ from what this repo calls that version.
 */
const PINNED_VERSIONS: Record<string, string> = {
  // MUT-1112: usage_analytics v2 (history [1], person) and notifications_desk v1 (device).
  '1.0.0': 'fbe9ce16b4829fb111342226d397494d06aa53d3bc1e6f635cb50f6b4cc8ebec',
  // MUT-1237: + notifications_reminders v1 (device), the reminders ask (MUT-606).
  '1.1.0': '068fa9a3608f28467256dbad658811e50603f50cc3f2b7e4d51f8fc35414ed0b',
  // MUT-1253: + receipt_ai v1 (person), the AI reading agreement, with plain points.
  '1.2.0': 'da969af06c8b28ca3d9258b2041c7dedac801fe24833eb880b8298b506f7e34e',
  // MUT-1319 (ADR-464): receipt_ai v2 (history [1]): AI reading by Anthropic, in whatever region it uses.
  '1.3.0': 'b0e3e664ee1e1be8f34ebf2a9cb94fc4cf095ecc21e8ce8c9e3629697e73f756',
  // MUT-778 (Basel, 2026-12-12): usage_analytics re-asks a prompt decline after 90 days (reask.declinedPromptAfterDays).
  '1.4.0': '00cd47324bfa0662c7feb403be50ee755e00a5067115ccda213931f52958a93c',
  // MUT-2318 (ADR-724): + marketing_email v1 (person, no strings: asked on the sign-up screen, never by the engine).
  '1.5.0': '0209a7e0de35426b87c998b644378b0a6495e91146fb3e5ae0abaa8562f84994',
};

/** sha256 of reask-cases.json per its `version`, append-only, for the phone's copy (MUT-1113). */
const PINNED_CASES: Record<number, string> = {
  1: '57a493dc9f799f0beb6c044e72e1ebb67891d1e113d9e33652b456c5bb06b840',
  // MUT-778: a fixed `now`, `answeredAt` on answers, the 90-day prompt re-ask cases.
  2: '5584b7e1a7a8ca04943288847f36d9aa600db50f5d24dd0192a4e15c73e99fec',
};

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('consent catalog contract', () => {
  it('pins the catalog’s bytes under its version', () => {
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as { version: string };
    expect(Object.keys(PINNED_VERSIONS), `add a row for catalog version ${catalog.version}`).toContain(catalog.version);
    expect(sha256(CATALOG_PATH), 'catalog.json changed without a new version (bump it and append a row here)').toBe(PINNED_VERSIONS[catalog.version]);
  });

  it('pins the shared re-ask case table under its version', () => {
    const table = JSON.parse(readFileSync(CASES_PATH, 'utf8')) as { version: number };
    expect(Object.keys(PINNED_CASES).map(Number)).toContain(table.version);
    expect(sha256(CASES_PATH), 'reask-cases.json changed without a new version').toBe(PINNED_CASES[table.version]);
  });

  it('keeps every list at 3 to 4 string ids, points at 1 to 4, and every string id unique across the catalog', () => {
    type Strings = { title: string; taken?: string[]; notTaken?: string[]; points?: string[]; accept: string; decline: string };
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as { consents: Array<{ id: string; strings?: Strings }> };
    const all: string[] = [];
    // MUT-2318: an entry without strings is never shown by the engine (marketing_email).
    for (const entry of catalog.consents.filter((e): e is { id: string; strings: Strings } => e.strings !== undefined)) {
      const { taken = [], notTaken = [], points = [] } = entry.strings;
      for (const list of [taken, notTaken].filter((l) => l.length > 0)) {
        expect(list.length, entry.id).toBeGreaterThanOrEqual(3);
        expect(list.length, entry.id).toBeLessThanOrEqual(4);
      }
      expect(points.length, entry.id).toBeLessThanOrEqual(4);
      expect(taken.length + points.length, `${entry.id} has something to read`).toBeGreaterThan(0);
      all.push(entry.strings.title, ...taken, ...notTaken, ...points, entry.strings.accept, entry.strings.decline);
    }
    expect(new Set(all).size).toBe(all.length);
  });
});
