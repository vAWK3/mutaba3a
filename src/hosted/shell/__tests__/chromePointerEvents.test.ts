import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The chrome (`.hp-chrome`) passes presses through to the page, and gives them back only to links and glass. Anything
 * that renders a layer inside it (the chip's sheet, the ✦ menu, the bell's list) must take its presses back, or its
 * buttons and its scrim are dead on a real screen. jsdom does not load the stylesheet, so the rule is read from it:
 * the ✦ menu's Add tiles are buttons and went dead this way.
 */

const css = readFileSync(resolve(__dirname, '../../hosted.css'), 'utf8');

describe('the chrome passes presses through, the sheet layers take them back', () => {
  it("lets every .hp-sheet-layer inside .hp-chrome take presses (the ✦ menu's Add tiles are buttons, not links)", () => {
    expect(css).toMatch(/\.hp-chrome \.hp-sheet-layer\s*\{[^}]*pointer-events:\s*auto/);
  });
});
