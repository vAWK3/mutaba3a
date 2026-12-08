import { describe, expect, it } from 'vitest';
import { parseGuide, type Guide, type LocalizedText } from '../../../guides/guideSchema';
import drafts from '../portal-he.json';

/**
 * MUT-1454: the Hebrew drafts for the portal guides. Each draft is merged into its live guide, the result must pass the
 * guide format (so a missing line or step count mismatch fails here), and no Hebrew line may carry a rate or currency.
 * Promotion into src/content/guides waits for Basel's and the lawyer's sign-off (gate D).
 */

const live = import.meta.glob('../../../guides/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const liveOf = (id: string) => live[`../../../guides/${id}.json`] as Record<string, unknown> | undefined;
const portalIds = Object.entries(live)
  .filter(([, raw]) => (raw as { surfaces: string[] }).surfaces.includes('portal'))
  .map(([path]) => path.replace(/^.*\/(.+)\.json$/, '$1'))
  .sort();

type Draft = { title: string; lead: string; steps: string[]; note?: string; ifStuck?: string };
const draftsById = drafts as unknown as Record<string, Draft>;

/** The live guide with its Hebrew lines added; a field the draft does not name keeps no Hebrew (the format then refuses it). */
function withHebrew(id: string): Record<string, unknown> {
  const raw = structuredClone(liveOf(id)) as Record<string, unknown>;
  const draft = draftsById[id];
  const withHe = (text: unknown, he: string) => ({ ...(text as LocalizedText), he });
  raw.title = withHe(raw.title, draft.title);
  raw.lead = withHe(raw.lead, draft.lead);
  const steps = raw.steps as Array<{ text: LocalizedText }>;
  raw.steps = steps.map((step, i) => ({ ...step, text: withHe(step.text, draft.steps[i] ?? '') }));
  if (raw.note) raw.note = withHe(raw.note, draft.note ?? '');
  if (raw.ifStuck) raw.ifStuck = withHe(raw.ifStuck, draft.ifStuck ?? '');
  return raw;
}

describe('the Hebrew drafts for portal guides (MUT-1454)', () => {
  it('there is one draft for every portal guide, and no draft for a guide that is not on the portal', () => {
    expect(Object.keys(draftsById).filter((k) => !k.startsWith('_')).sort()).toEqual(portalIds);
  });

  it.each(portalIds)('%s merged with its Hebrew passes the guide format', (id) => {
    const result = parseGuide(withHebrew(id), id);
    expect(result.ok ? [] : result.problems).toEqual([]);
  });

  it.each(portalIds)('%s has as many Hebrew steps as the live guide has steps', (id) => {
    const liveSteps = (liveOf(id)?.steps as unknown[]).length;
    expect(draftsById[id].steps).toHaveLength(liveSteps);
    for (const line of draftsById[id].steps) expect(line.trim().length).toBeGreaterThan(0);
  });

  it('a note or stuck line in the live guide has a Hebrew draft, and no draft adds one the guide lacks', () => {
    for (const id of portalIds) {
      const liveRaw = liveOf(id) as Record<string, unknown>;
      expect(!!draftsById[id].note, `${id} note`).toBe(!!liveRaw.note);
      expect(!!draftsById[id].ifStuck, `${id} ifStuck`).toBe(!!liveRaw.ifStuck);
    }
  });

  it('no Hebrew line states a rate, an amount or a currency symbol (MUT-673)', () => {
    const lines = portalIds.flatMap((id) => JSON.stringify(draftsById[id]).match(/"[^"]*"/g) ?? []);
    expect(lines.filter((line) => /[%₪$€]|\bNIS\b|\bILS\b/i.test(line))).toEqual([]);
  });

  it('the merged guide keeps the live guide id and surfaces', () => {
    for (const id of portalIds) {
      const merged = parseGuide(withHebrew(id), id);
      expect(merged.ok).toBe(true);
      if (merged.ok) {
        const guide: Guide = merged.guide;
        expect(guide.id).toBe(id);
        expect(guide.surfaces).toEqual((liveOf(id) as { surfaces: string[] }).surfaces);
      }
    }
  });
});
