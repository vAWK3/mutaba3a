import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1465 (Basel, 2026-12-08: "all icons must follow our icon custom icon set, nothing outside of it and not in relevance
 * to it"): no new inline `<svg` under src/hosted. An icon comes from the set (`src/components/icons/generated`, from
 * `assets/icons/source`); one the set lacks is ordered from Claude Design, never drawn here.
 *
 * The files below were already drawing SVG when the guard arrived. Each count may only go down: a file not listed, or a
 * higher count, fails; a lower count fails too, so the list shrinks with the code (lower it, or delete the line).
 * Illustrations and motion (ActivatingMotion, WelcomePage's art) are not icons; the rest is debt, ticketed under MUT-804.
 */
const BASELINE: Readonly<Record<string, number>> = {
  // The passkey mark: the set has no passkey icon (needs passkey icon, Claude Design).
  'components/Icons.tsx': 1,
  // Drawn icons that have a set equivalent or need ordering (tech debt).
  'components/IncomeCaptureDrawer.tsx': 1,
  'components/expenseForm/ExpenseVatRow.tsx': 1,
  'components/CodeReveal.tsx': 2,
  'components/SaveMoment/SaveMoment.tsx': 1,
  'components/VatIcons.tsx': 6,
  'moments/TipFrame.tsx': 1,
  // Illustration and motion, not icons.
  'components/ActivatingMotion.tsx': 1,
  'pages/auth/WelcomePage.tsx': 1,
};

const ROOT = path.resolve(__dirname, '..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__' || entry.name === 'node_modules') return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : [];
  });
}

const counts = Object.fromEntries(
  sources(ROOT)
    .map((file) => [path.relative(ROOT, file), (fs.readFileSync(file, 'utf8').match(/<svg\b/g) ?? []).length] as const)
    .filter(([, count]) => count > 0),
);

describe('no inline icons under src/hosted (MUT-1465)', () => {
  it('draws no SVG beyond the listed files and counts', () => {
    expect(counts).toEqual(BASELINE);
  });
});
