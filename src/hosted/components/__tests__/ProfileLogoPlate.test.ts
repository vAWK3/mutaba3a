import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A profile's logo (MUT-646) is a print logo, made for white paper, often a PNG with a transparent ground. Shown on the
 * bare page it vanishes in dark mode (dark ink on a dark canvas), so it sits on a paper plate: a circle with a soft
 * light ground in both themes, toned down in dark so it doesn't glare. Layout and paint aren't computed in jsdom, so
 * the rule is pinned in the stylesheet.
 */
const css = readFileSync(join(process.cwd(), 'src/hosted/hosted.css'), 'utf8');

function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

/** Every value `--name` is given in the stylesheet, in order: light `:root`, the OS-dark block, forced dark. */
function values(name: string): string[] {
  return [...css.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim());
}

describe('profile logo plate', () => {
  it('draws the logo inside a circle on the plate, inset so a square logo keeps its corners', () => {
    const logo = rule('.hp-profile-logo');
    expect(logo).toMatch(/border-radius:\s*var\(--radius-pill\)/);
    expect(logo).toMatch(/background:\s*var\(--hp-logo-plate\)/);
    expect(logo).toMatch(/object-fit:\s*contain/);
    expect(logo).toMatch(/padding:/);
    expect(logo).toMatch(/box-sizing:\s*border-box/);
  });

  it('defines the plate for light, OS dark and forced dark, and dark is its own softer plate', () => {
    const plates = values('--hp-logo-plate');
    expect(plates).toHaveLength(3);
    expect(plates[0]).toContain('--m-paper-white');
    expect(plates[1]).toBe(plates[2]);
    expect(plates[1]).not.toBe(plates[0]);
    expect(values('--hp-logo-plate-edge')).toHaveLength(3);
  });
});
