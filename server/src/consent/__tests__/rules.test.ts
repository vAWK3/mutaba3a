import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONSENT_CATALOG, consentEntry } from '../catalog.js';
import { shouldAsk, type ConsentRuleAnswer, type ConsentRuleEntry } from '../rules.js';

/**
 * MUT-1112 AC1, AC2, AC8 (ADR-386): `shouldAsk` against the shared case table. The phone's Dart `shouldAsk` (MUT-1113)
 * runs the same file, copied byte for byte beside its catalog, so the two can't drift.
 */
interface CaseTable {
  version: number;
  now: string;
  entries: Record<string, ConsentRuleEntry>;
  cases: Array<{ name: string; entry: string; answer: ConsentRuleAnswer | null; ask: boolean }>;
}

const table = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/reask-cases.json'), 'utf8')) as CaseTable;

describe('shouldAsk (the shared case table)', () => {
  it.each(table.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const entry = table.entries[c.entry];
    expect(entry, c.entry).toBeDefined();
    expect(shouldAsk(entry!, c.answer, new Date(table.now))).toBe(c.ask);
  });

  it('covers every rule the plan names', () => {
    const names = table.cases.map((c) => c.name);
    for (const rule of ['no answer: ask', 'yes at v1 from the prompt: never again', 'no at v1 from the prompt: asked once at v2', 'no at v1 from Settings: final', 'legacy no at v1: asked once at v2', 'no at v2 from the prompt: final', 'yes at v2: never again', 'Settings off at v2: final', 'no at v2 from the prompt 89 days ago: not yet', 'no at v2 from the prompt 90 days ago: asked again', 'Settings off at v2 a year ago: final']) {
      expect(names).toContain(rule);
    }
  });

  it('the table’s usage entry is the catalog’s usage_analytics', () => {
    const usage = consentEntry('usage_analytics', CONSENT_CATALOG)!;
    expect({ version: usage.version, history: usage.history, reask: usage.reask }).toEqual(table.entries.usage_v2);
  });

  it('asks a v1 decliner exactly once: their v2 answer is final', () => {
    const usage = consentEntry('usage_analytics')!;
    expect(shouldAsk(usage, { version: 1, choice: 'no', source: 'prompt' })).toBe(true);
    expect(shouldAsk(usage, { version: 2, choice: 'no', source: 'prompt' })).toBe(false);
    expect(shouldAsk(usage, { version: 2, choice: 'yes', source: 'prompt' })).toBe(false);
  });
});
