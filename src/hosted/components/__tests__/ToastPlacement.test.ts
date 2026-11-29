import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A toast never covers an open drawer's action row (release blocker after MUT-665 raised the toast over the drawer so
 * its Undo stays pressable). Layout is not computed in jsdom, so the rule is pinned in the stylesheet: with a drawer
 * open the toast leaves the bottom corner the drawer's footer sits in.
 */
const css = readFileSync(join(process.cwd(), 'src/hosted/hosted.css'), 'utf8');

/** The declarations of the first rule whose selector is exactly `selector`; the phone variant is the one indented in its media query (the last). */
function rule(selector: string, phone = false): string {
  const start = phone ? css.lastIndexOf(`  ${selector} {`) : css.indexOf(`${selector} {`);
  expect(start, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('toast placement over a drawer', () => {
  it('stays above the drawer (201) so the statement link Undo is visible and clickable', () => {
    const z = Number(/z-index:\s*(\d+)/.exec(rule('.hp-toast'))?.[1]);
    expect(z).toBeGreaterThan(201);
  });

  it('moves to the inline-start side while a drawer is open, clear of the drawer that sits at the inline-end', () => {
    const open = rule('body:has(.drawer) .hp-toast');
    expect(open).toMatch(/inset-inline-end:\s*auto/);
    expect(open).toMatch(/inset-inline-start:/);
  });

  it('on a phone, where the drawer fills the screen, sits under the drawer header, never at the footer', () => {
    const open = rule('body:has(.drawer) .hp-toast', true);
    expect(open).toMatch(/inset-block-end:\s*auto/);
    expect(open).toMatch(/inset-block-start:/);
  });
});
