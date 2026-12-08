import { describe, expect, it } from 'vitest';
import { SCENE_ART } from '../../../components/illustrations/generated';
import { parseGuide } from '../../guides/guideSchema';

/**
 * MUT-672: draft guides wait here until Basel signs the copy deck (MUT-673). They are NOT in `src/content/guides`,
 * because every file there reaches the portal's registry and, with `web` in `surfaces`, the public help pages.
 * This test holds a draft to the same format as a live guide; art that is not drawn yet is listed, not a failure
 * (the Claude Design brief for it sits beside the draft). Promoting a draft is in `README.md`.
 */
const files = import.meta.glob('../*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const drafts = Object.entries(files).map(([path, raw]) => ({ id: path.replace(/^\.\.\/(.+)\.json$/, '$1'), raw }));
const live = import.meta.glob('../../guides/*.json');
/** A drawn scene with no `-rtl` twin is direction-neutral (the mark, a symmetric object), as Claude Design delivered it. */
const NEUTRAL_SCENES: readonly string[] = ['guide-signup-hero', 'guide-signup-1', 'guide-owed-2', 'guide-elsewhere-2', 'guide-reports-2'];

describe('the draft guides', () => {
  it.each(drafts.map((d) => [d.id, d.raw] as const))('%s.json parses as a guide', (id, raw) => {
    const result = parseGuide(raw, id);
    expect(result.ok ? [] : result.problems).toEqual([]);
  });

  it('no draft has the id of a live guide', () => {
    const liveIds = Object.keys(live).map((p) => p.replace(/^.*\/(.+)\.json$/, '$1'));
    expect(drafts.map((d) => d.id).filter((id) => liveIds.includes(id))).toEqual([]);
  });

  it('states no rate, amount or currency (MUT-673)', () => {
    const lines = drafts.flatMap((d) => JSON.stringify(d.raw).match(/"(?:ar|en|he)":"([^"]*)"/g) ?? []);
    expect(lines.filter((line) => /[%₪$€]|\bNIS\b|\bILS\b/i.test(line))).toEqual([]);
  });

  it('a scene that is drawn has its -rtl twin; scenes not drawn yet are the art still to order', () => {
    const problems: string[] = [];
    for (const { id, raw } of drafts) {
      const result = parseGuide(raw, id);
      if (!result.ok) continue;
      for (const scene of [result.guide.hero, ...result.guide.steps.map((s) => s.scene)]) {
        if (Object.hasOwn(SCENE_ART, scene) && !Object.hasOwn(SCENE_ART, `${scene}-rtl`) && !NEUTRAL_SCENES.includes(scene)) problems.push(`${id}: "${scene}" has no -rtl drawing`);
      }
    }
    expect(problems).toEqual([]);
  });
});
